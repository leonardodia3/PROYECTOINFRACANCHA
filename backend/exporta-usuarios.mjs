// Lambda "exporta usuarios 03:30": Cognito no tiene respaldo nativo, así que cada día se guarda
// correo, nombre y grupo de cada usuario en un bucket de us-east-2 (sin contraseñas).
import { CognitoIdentityProviderClient, ListUsersInGroupCommand } from "@aws-sdk/client-cognito-identity-provider";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const cognito = new CognitoIdentityProviderClient({});
const s3 = new S3Client({ region: process.env.REGION_RECUPERACION });

export const handler = async () => {
  const usuarios = {};
  for (const grupo of ["cliente", "dueno", "admin"]) {
    let NextToken;
    do {
      const r = await cognito.send(new ListUsersInGroupCommand({ UserPoolId: process.env.USER_POOL_ID, GroupName: grupo, NextToken }));
      for (const u of r.Users || []) {
        const attr = (n) => u.Attributes?.find((a) => a.Name === n)?.Value || "";
        usuarios[u.Username] ??= { username: u.Username, email: attr("email"), nombre: attr("name"), habilitado: u.Enabled, grupos: [] };
        usuarios[u.Username].grupos.push(grupo);
      }
      NextToken = r.NextToken;
    } while (NextToken);
  }
  const fecha = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const lista = Object.values(usuarios);
  await s3.send(new PutObjectCommand({
    Bucket: process.env.BUCKET_COPIA_USUARIOS,
    Key: `usuarios/${fecha}.json`,
    Body: JSON.stringify({ exportadoEn: new Date().toISOString(), total: lista.length, usuarios: lista }),
    ContentType: "application/json",
  }));
  return { exportados: lista.length };
};
