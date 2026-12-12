"""Verifica que Grafana recibe STS y que la identidad de origen queda aislada."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "scripts/configurar-grafana-aws.py"

class PruebasCredencialesGrafana(unittest.TestCase):
    def preparar(self, directory):
        root = Path(directory)
        script = root / "scripts/configurar-grafana-aws.py"
        script.parent.mkdir()
        shutil.copy2(SOURCE, script)
        target = root / "monitoreo/secrets/aws-credentials"
        target.parent.mkdir(parents=True)
        target.write_text("sesion anterior", encoding="utf-8")
        return root, script, target

    def test_root_no_reemplaza_la_sesion_existente(self):
        with TemporaryDirectory() as directory:
            root, script, target = self.preparar(directory)
            response = subprocess.CompletedProcess([], 0, "arn:aws:iam::000000000000:root\n", "")
            with patch.object(sys, "argv", [str(script), "--rol-arn", "rol-lectura"]), patch("subprocess.run", return_value=response) as run:
                with self.assertRaisesRegex(SystemExit, "root"):
                    runpy.run_path(str(script), run_name="__main__")
            self.assertEqual(target.read_text(encoding="utf-8"), "sesion anterior")
            self.assertEqual(run.call_count, 1)

    def test_origen_privado_solo_entrega_credenciales_sts_a_grafana(self):
        with TemporaryDirectory() as directory:
            root, script, target = self.preparar(directory)
            origin = root / "origen.json"
            origin.write_text(json.dumps({"AccessKeyId":"origen-de-prueba", "SecretAccessKey":"secreto-origen-de-prueba"}), encoding="utf-8")
            seen = {}
            def aws(command, **kwargs):
                env = kwargs["env"]
                for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
                    self.assertNotIn(name, env)
                self.assertIn("--profile", command)
                self.assertEqual(command[command.index("--profile") + 1], "cancha-go")
                self.assertIn("assume-role", command)
                self.assertIn("secreto-origen-de-prueba", Path(env["AWS_SHARED_CREDENTIALS_FILE"]).read_text(encoding="utf-8"))
                seen["temporal"] = Path(env["AWS_SHARED_CREDENTIALS_FILE"])
                return subprocess.CompletedProcess(command, 0, json.dumps({"Credentials":{"AccessKeyId":"sesion-prueba", "SecretAccessKey":"secreto-sesion", "SessionToken":"token-sesion", "Expiration":"fecha-de-prueba"}}), "")
            stdout = io.StringIO()
            with patch.object(sys, "argv", [str(script), "--rol-arn", "rol-lectura", "--archivo-origen", str(origin)]), patch.dict(os.environ, {"AWS_ACCESS_KEY_ID":"credencial-admin", "AWS_SECRET_ACCESS_KEY":"secreto-admin", "AWS_SESSION_TOKEN":"token-admin"}), patch("subprocess.run", side_effect=aws), contextlib.redirect_stdout(stdout):
                runpy.run_path(str(script), run_name="__main__")
            content = target.read_text(encoding="utf-8")
            self.assertIn("token-sesion", content)
            self.assertNotIn("origen-de-prueba", content)
            self.assertNotIn("admin", content)
            self.assertNotIn("secreto", stdout.getvalue())
            self.assertFalse(seen["temporal"].exists())

    def test_archivo_invalido_no_invoca_aws_ni_reemplaza_sesion(self):
        with TemporaryDirectory() as directory:
            root, script, target = self.preparar(directory)
            origin = root / "origen.json"
            origin.write_text(json.dumps({"AccessKeyId":"valor\ninyectado", "SecretAccessKey":"prueba"}), encoding="utf-8")
            with patch.object(sys, "argv", [str(script), "--rol-arn", "rol-lectura", "--archivo-origen", str(origin)]), patch("subprocess.run") as run:
                with self.assertRaisesRegex(SystemExit, "inválido"):
                    runpy.run_path(str(script), run_name="__main__")
            run.assert_not_called()
            self.assertEqual(target.read_text(encoding="utf-8"), "sesion anterior")

if __name__ == "__main__":
    unittest.main()
