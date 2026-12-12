// En AWS, Terraform genera /config.js con los valores reales (infra/frontend.tf, recurso aws_s3_object.config).
// Para probar en local: copiar este archivo como config.js y completar los valores de `terraform output`.
self.CANCHA_CONFIG = {
  region: "us-east-1",
  cognitoDominio: "cancha-go-abc123.auth.us-east-1.amazoncognito.com",
  clientId: "xxxxxxxxxxxxxxxxxxxxxxxxxx",
  firebase: {
    apiKey: "AIza...",
    authDomain: "cancha-go.firebaseapp.com",
    projectId: "cancha-go",
    messagingSenderId: "1234567890",
    appId: "1:1234567890:web:abc123",
  },
  vapidKey: "BExxxx...",
};
