// Расшифровка открытки. Один модуль на сайт и на тесты сборки.
// Ключ содержимого K зашифрован под ключом из ответа (PBKDF2-SHA256 -> AES-GCM);
// без правильного ответа в файлах только шифр.

const enc = new TextEncoder();
const subtle = globalThis.crypto.subtle;

export function normalizeAnswer(raw) {
  return String(raw ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я]/g, "");
}

export const b64 = {
  to(bytes) {
    let s = "";
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s);
  },
  from(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export async function deriveKey(answer, salt, iterations) {
  const base = await subtle.importKey("raw", enc.encode(normalizeAnswer(answer)), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Возвращает сырой ключ содержимого или null, если ответ не подошёл ни к одному слоту.
export async function unwrapContentKey(answer, keyFile) {
  if (!normalizeAnswer(answer)) return null;
  const kek = await deriveKey(answer, b64.from(keyFile.salt), keyFile.iter);
  for (const slot of keyFile.slots) {
    try {
      const raw = await subtle.decrypt({ name: "AES-GCM", iv: b64.from(slot.iv) }, kek, b64.from(slot.key));
      return new Uint8Array(raw);
    } catch {
      // не этот слот
    }
  }
  return null;
}

// bundle = iv(12) || AES-GCM(K, plaintext); plaintext = u32 длина манифеста || манифест JSON || файлы
export async function openBundle(rawKey, bundleBytes) {
  const bytes = new Uint8Array(bundleBytes);
  const key = await subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12)));
  const len = new DataView(plain.buffer, plain.byteOffset, 4).getUint32(0, false);
  const manifest = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + len)));
  const body = plain.subarray(4 + len);
  const file = (name) => {
    const f = manifest.files[name];
    if (!f) throw new Error("нет файла " + name);
    return { bytes: body.subarray(f.off, f.off + f.len), type: f.type };
  };
  return { manifest, file };
}
