// A atualização do aplicativo: os três resultados da consulta, o download conferido e a limpeza dos APKs antigos.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test } from "node:test";

import { falso, json, limpar, src } from "./apoio.mjs";

const { atualizar, consultarVersao } = await src("atualizar");
const APK = "conteúdo do apk";
const V = { versionCode: 13, versionName: "2.1.0", sha256: createHash("sha256").update(APK).digest("hex") };
const EM = "file:///cache/";

beforeEach(limpar);

test("nova, em dia e não verificou são três respostas diferentes", async () => {
  const com = async (rede) => { falso.rede = rede; return consultarVersao(); };
  assert.deepEqual(await com(async () => json(V)), { estado: "nova", versao: V });
  assert.deepEqual(await com(async () => json({ ...V, versionCode: 12 })), { estado: "em dia" });
  for (const rede of [
    async () => { throw new TypeError("sem rede"); },
    async () => new Response("<html>", { status: 404 }),
    async () => new Response("<html>entre na rede do hotel</html>"),
    async () => json({ ...V, sha256: undefined }),
  ]) assert.deepEqual(await com(rede), { estado: "não verificou" });
});

test("baixa com progresso, confere, apaga os APKs antigos e abre o instalador", async () => {
  falso.arquivos.set(`${EM}deye-bridge-2.0.1.apk`, "velho").set(`${EM}outro.txt`, "fica");
  falso.baixar = async (_, o) => { o.onProgress({ bytesWritten: 5, totalBytes: 10 }); o.onProgress({ bytesWritten: 7, totalBytes: -1 }); return APK; };
  const pct = [];
  await atualizar(V, (p) => pct.push(p));
  assert.deepEqual(pct, [50, null]);
  assert.deepEqual([...falso.arquivos.keys()], [`${EM}outro.txt`, `${EM}deye-bridge-2.1.0.apk`]);
  assert.equal(falso.intents[0].data, "content:///cache/deye-bridge-2.1.0.apk");
});

test("se já baixou e confere, não baixa de novo", async () => {
  falso.arquivos.set(`${EM}deye-bridge-2.1.0.apk`, APK);
  falso.baixar = async () => assert.fail("baixou de novo");
  await atualizar(V);
  assert.equal(falso.intents.length, 1);
});

test("arquivo com defeito ou download que falha: apaga, explica e não abre o instalador", async () => {
  falso.baixar = async () => "adulterado";
  await assert.rejects(atualizar(V), /defeito/);
  falso.baixar = async () => { throw new Error("response has status: 502"); };
  await assert.rejects(atualizar(V), /Não deu para baixar/);
  assert.equal(falso.arquivos.size, 0);
  assert.equal(falso.intents.length, 0);
});
