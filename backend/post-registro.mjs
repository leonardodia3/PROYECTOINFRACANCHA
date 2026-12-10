// Disparador de Cognito (post-confirmación): todo usuario nuevo entra al grupo "cliente"
// y se crea su perfil en la tabla de reservas.
import { CognitoIdentityProviderClient, AdminAddUserToGroupCommand } from "@aws-sdk/client-cognito-identity-provider";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLA_RESERVAS, claves } from "./lib/comun.mjs";

const cognito = new CognitoIdentityProviderClient({});

export const handler = async (event) => {
  if (event.triggerSource !== "PostConfirmation_ConfirmSignUp") return event;
  const a = event.request.userAttributes;
  await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: event.userPoolId, Username: event.userName, GroupName: "cliente" }));
  try {
    await ddb.send(new PutCommand({
      TableName: TABLA_RESERVAS,
      Item: { ...claves.perfil(a.sub), sub: a.sub, email: a.email, nombre: a.name || "", inasistencias: [], creadoEn: new Date().toISOString() },
      ConditionExpression: "attribute_not_exists(pk)",
    }));
  } catch (e) {
    if (e.name !== "ConditionalCheckFailedException") throw e;
  }
  return event;
};
