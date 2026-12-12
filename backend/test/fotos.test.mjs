import { test } from "node:test";
import assert from "node:assert/strict";
const { crearClienteFotos, firmarFoto }=await import("../dueno.mjs");
test("la URL de foto firma Content-Type y no impone el checksum de un cuerpo vacío",async()=>{
 const client=crearClienteFotos({region:"us-east-1",credentials:{accessKeyId:"prueba",secretAccessKey:"prueba"}});
 const url=new URL(await firmarFoto("bucket-prueba","fotos/k1/imagen.png","image/png",client));
 assert.ok(url.searchParams.get("X-Amz-SignedHeaders").split(";").includes("content-type"));
 assert.equal(url.searchParams.has("x-amz-checksum-crc32"),false);
 assert.equal(url.searchParams.get("X-Amz-Expires"),"300");
});
