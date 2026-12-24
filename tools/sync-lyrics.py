#!/usr/bin/env python3
"""Sincroniza la letra de cada canción con la voz y arma los subtítulos.

    pip install numpy onnxruntime
    python3 tools/sync-lyrics.py volny              # solo las canciones que falten
    python3 tools/sync-lyrics.py volny 06-sudba     # rehace esa canción
    node tools/import-album.mjs volny               # marca en album.json las que tienen subtítulos

Las letras salen de luisfadermusica (letras/<mundo>/<canción>.txt), un verso por línea. Las que
allá no están se guardan en albums/<mundo>/letras/<canción>.txt, que tiene prioridad. El texto
no se toca: un modelo de reconocimiento de voz (MMS, 1,2 GB, se baja una vez) solo busca en qué
momento se canta cada verso. Escribe albums/<mundo>/subs/<canción>.json con [desde, hasta, verso].
Necesita ffmpeg. Tarda unos 20 segundos por canción en una compu de 4 núcleos.
"""
import json, re, subprocess, sys, unicodedata, urllib.error, urllib.request
from pathlib import Path

import numpy as np
import onnxruntime as ort

LYRICS = "https://raw.githubusercontent.com/luisfader/luisfadermusica/main/letras/"
MODEL = "https://huggingface.co/onnx-community/mms-300m-1130-forced-aligner-ONNX/resolve/main/"
CACHE = Path.home() / ".cache" / "fadertv"
ALBUMS = Path(__file__).resolve().parent.parent / "albums"
RATE = 16000          # el modelo escucha a 16 kHz
STEP = 320            # y da un resultado cada 320 muestras (20 ms)
FREE = 99             # comodín entre versos: música, coros o algo que no está en la letra
LEAD, TAIL = .15, .5  # el subtítulo entra un poco antes y se va un poco después de la voz
SPLIT = 4             # segundos de silencio que parten un verso
DOUBT, RUSH = -3.5, .05   # verso no reconocido y a menos de 50 ms por letra: señal de una estrofa que no se canta
SKIP = 3              # cuánto cuesta, por letra, dar un verso por no cantado
STANZA = 3            # versos seguidos que hacen falta para darlos por no cantados
LOST = -7.5           # no reconocido para nada
JOIN = 1.5            # pausas más cortas que esto no apagan el subtítulo
CYRILLIC = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
                    "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch  y  e yu ya".split(" ")))


def fetch(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(url, part)
        part.rename(path)
    return path


def letters(text, vocab):
    """Las letras latinas con las que el modelo entiende el texto."""
    text = "".join(CYRILLIC.get(c, c) for c in text.lower().replace("’", "'"))
    return [c for c in unicodedata.normalize("NFD", text) if c in vocab]


def listen(model, src):
    """Probabilidad (log) de cada letra cada 20 ms."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-ar", str(RATE), "-ac", "1", "-f", "f32le", "-"],
                         stdout=subprocess.PIPE, check=True).stdout
    audio = np.frombuffer(raw, np.float32)
    audio = np.pad(audio, (0, -len(audio) % STEP + 400))
    block, edge, out = 30 * RATE, 2 * RATE, []   # de a 30 s, con 2 s de contexto a cada lado
    for a in range(0, len(audio) - 400, block):
        left = max(0, a - edge)
        x = audio[left:a + block + edge]
        if len(x) < 800:
            break
        x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
        z = model.run(None, {"input_values": x[None].astype(np.float32)})[0][0]
        z = z - z.max(1, keepdims=True)
        z -= np.log(np.exp(z).sum(1, keepdims=True))
        k = (a - left) // STEP
        out.append(z[k:k + block // STEP])
    return np.concatenate(out)


def align(probs, lines, vocab, skipping=False):
    """Camino más probable por toda la letra (Viterbi). Devuelve (desde, hasta, nota) por verso.

    Con `skipping`, puede saltear versos enteros: en su lugar devuelve None."""
    tokens, owner, starts = [], [], []
    for i, line in enumerate(lines):
        starts.append(2 * len(tokens) + 1)
        tokens += [FREE] + [vocab[c] for c in letters(line, vocab)]
        owner += [None] + [i] * (len(tokens) - len(owner) - 1)
    starts.append(2 * len(tokens) + 1)
    tokens.append(FREE); owner.append(None)

    # Estados: silencio, letra, silencio, letra… Entre dos letras distintas el silencio es opcional.
    T, S, tk = len(probs), 2 * len(tokens) + 1, np.array(tokens)
    emit = np.empty((T, S), np.float32)
    emit[:, 0::2] = probs[:, [0]]
    for k, t in enumerate(tokens):
        emit[:, 2 * k + 1] = -.05 if t == FREE else probs[:, t]
    no_gap, no_free = np.zeros(S, bool), np.zeros(S, bool)
    no_gap[3::2] = tk[1:] != tk[:-1]
    no_free[5::2] = tk[1:-1] == FREE
    score = np.full(S, -1e9, np.float32)
    score[[0, 1, 3]] = emit[0, [0, 1, 3]]
    back = np.zeros((T, S), np.int8)
    starts = np.array(starts)
    price = SKIP * np.array([len(letters(l, vocab)) for l in lines]) if skipping else np.inf
    before = dict(zip(starts[1:].tolist(), starts[:-1].tolist()))
    for t in range(1, T):
        c = np.full((5, S), -1e9, np.float32)
        c[0], c[1, 1:] = score, score[:-1]
        c[2, 2:] = np.where(no_gap[2:], score[:-2], -1e9)
        c[3, 4:] = np.where(no_free[4:], score[:-4], -1e9)
        c[4, starts[1:]] = score[starts[:-1]] - price
        back[t] = c.argmax(0)
        score = c[back[t], np.arange(S)] + emit[t]

    s, hits = S - 3 + int(np.argmax(score[-3:])), [[] for _ in lines]
    for t in range(T - 1, -1, -1):
        if s % 2 and owner[s // 2] is not None:
            hits[owner[s // 2]].append((t, probs[t, tokens[s // 2]]))
        s = before[s] if back[t, s] == 4 else s - (0, 1, 2, 4)[back[t, s]]
    sec, out = STEP / RATE, []
    for h in hits:
        if not h:
            out.append(None)
            continue
        # Si una palabra quedó lejos del resto del verso, no estira el subtítulo: vale el grupo más grande.
        h, groups = h[::-1], [[]]
        for hit in h:
            if groups[-1] and (hit[0] - groups[-1][-1][0]) * sec > SPLIT:
                groups.append([])
            groups[-1].append(hit)
        main = max(groups, key=len)
        out.append((main[0][0] * sec, (main[-1][0] + 1) * sec, float(np.mean([p for _, p in h]))))
    return out


def place(probs, lines, vocab):
    """Alinea y separa las estrofas que están en la letra pero no se cantan. Devuelve (verso, desde, hasta, nota)."""
    times, unsung = align(probs, lines, vocab), set()
    if sum(p < DOUBT and b - a < RUSH * len(l) for (a, b, p), l in zip(times, lines)) >= STANZA:
        run = []
        for i, t in enumerate(align(probs, lines, vocab, skipping=True) + [()]):
            if t is None:
                run.append(i)
                continue
            if len(run) >= STANZA:   # un verso suelto salteado es más bien uno que se entiende mal
                unsung.update(run)
            run = []
        times = align(probs, [l for i, l in enumerate(lines) if i not in unsung], vocab)
    left, placed = iter(times), []
    for i, line in enumerate(lines):
        if i in unsung:
            continue
        t = next(left)
        if t[2] < LOST:
            unsung.add(i)
        else:
            placed.append((line, *t))
    return placed, [lines[i] for i in sorted(unsung)]


def cues(placed):
    out = []
    for line, a, b, _ in placed:
        a, b = max(0, a - LEAD), b + TAIL
        if out and a - out[-1][1] < JOIN:
            out[-1][1] = a
        out.append([a, b, line])
    return [[round(a, 2), round(b, 2), line] for a, b, line in out]


def main():
    if len(sys.argv) < 2 or not re.fullmatch(r"[\w-]+", sys.argv[1]):
        sys.exit("Uso: python3 tools/sync-lyrics.py <mundo> [canción…]")
    world, only = sys.argv[1], sys.argv[2:]
    album = json.loads((ALBUMS / world / "album.json").read_text())
    model = vocab = None
    for track in album["tracks"]:
        name = track["src"].rsplit("/", 1)[1].removesuffix(".mp3")
        dest = ALBUMS / world / "subs" / (name + ".json")
        if name not in only if only else dest.exists():
            continue
        own = ALBUMS / world / "letras" / (name + ".txt")
        try:
            text = own.read_text() if own.exists() else urllib.request.urlopen(f"{LYRICS}{world}/{name}.txt").read().decode()
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            continue  # instrumental, o todavía sin letra
        if not model:
            vocab = json.loads(fetch(MODEL + "vocab.json", CACHE / "vocab.json").read_text())
            model = ort.InferenceSession(str(fetch(MODEL + "onnx/model.onnx", CACHE / "mms.onnx")))
        lines = [l.strip() for l in text.splitlines() if letters(l, vocab) and l.strip()[0] not in "(["]  # «(respiro)» o «[Chorus]» no se cantan
        placed, skipped = place(listen(model, track["src"]), lines, vocab)
        dest.parent.mkdir(exist_ok=True)
        dest.write_text("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False) for c in cues(placed)) + "\n]\n")
        print(f"{track['title']}: {len(placed)} versos")
        for line in skipped:
            print(f"   no se canta: {line}")
        for line, a, _, p in placed:
            if p < DOUBT:
                print(f"   revisar {int(a // 60)}:{a % 60:04.1f}  {line}")


if __name__ == "__main__":
    main()
