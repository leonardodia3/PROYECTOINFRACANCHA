pipeline {
  agent any
  options {
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '10'))
    timeout(time: 120, unit: 'MINUTES')
    skipDefaultCheckout(true)
  }
  parameters {
    booleanParam(name: 'DESPLEGAR', defaultValue: false, description: 'Planificar y solicitar aprobación para producción; solo main')
    booleanParam(name: 'BOOTSTRAP', defaultValue: false, description: 'Planificar bucket del estado; requiere aprobación independiente')
    choice(name: 'ALCANCE', choices: ['aplicacion', 'solo-grafana', 'solo-presupuesto'], description: 'Los alcances aislados recuperan Grafana o presupuesto durante el bloqueo de CloudFront; siempre plan y aprobación')
    string(name: 'TF_STATE_BUCKET', defaultValue: '', description: 'Bucket existente o nombre esperado del bootstrap')
  }
  environment {
    AWS_REGION = 'us-east-1'
    AWS_DEFAULT_REGION = 'us-east-1'
    TF_IN_AUTOMATION = 'true'
    AWS_PROFILE = 'cancha-go'
    AWS_DEFAULT_PROFILE = 'cancha-go'
    AWS_SHARED_CREDENTIALS_FILE = '/dev/null'
    TF_PLUGIN_CACHE_DIR = "${WORKSPACE}/.terraform-cache"
  }
  stages {
    stage('Checkout') { steps { checkout scm } }
    stage('Herramientas') {
      steps {
        sh 'mkdir -p reports "$TF_PLUGIN_CACHE_DIR"'
        sh 'node --version && npm --version && python --version && terraform version && aws --version && checkov --version'
        sh 'mkdir -p reports "$TF_PLUGIN_CACHE_DIR" && python scripts/verificar-entorno.py'
      }
    }
    stage('Dependencias') { steps { dir('backend') { sh 'npm ci' } } }
    stage('Pruebas') {
      steps {
        sh 'python -m unittest discover -s tests -v && python -m unittest discover -s pruebas -v'
        sh 'node --test --test-reporter=junit --test-reporter-destination=reports/node.xml backend/test/*.test.mjs'
        sh 'python scripts/verificar-frontend.py'
      }
    }
    stage('Checkov') {
      steps { sh 'python scripts/verificar-checkov.py' }
    }
    stage('Terraform init') {
      steps {
        sh 'python scripts/inicializar-terraform.py infra && python scripts/inicializar-terraform.py infra/bootstrap && python scripts/inicializar-terraform.py infra/terraform/environments/staging'
      }
    }
    stage('Terraform fmt') { steps { sh 'terraform -chdir=infra fmt -check -recursive' } }
    stage('Terraform validate') {
      steps { sh 'for folder in infra infra/bootstrap infra/terraform/environments/staging; do python scripts/inicializar-terraform.py "$folder" validate || exit 1; done' }
    }
    stage('Preparar producción') {
      when { expression { params.DESPLEGAR || params.BOOTSTRAP } }
      steps {
        script {
          if (!(params.ALCANCE in ['aplicacion', 'solo-grafana', 'solo-presupuesto'])) { error('Alcance no permitido') }
          if (env.BRANCH_NAME != 'main') { error('Solo el trabajo multibranch main puede desplegar') }
          if (!params.TF_STATE_BUCKET.matches('[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]')) { error('Indica un bucket de estado válido') }
          env.STATE_BUCKET = params.TF_STATE_BUCKET
        }
        sh 'python scripts/verificar-ci.py'
      }
    }
    stage('Bootstrap aprobado') {
      when { expression { params.BOOTSTRAP } }
      steps {
        withCredentials([file(credentialsId: 'cancha-go-aws', variable: 'AWS_CONFIG_FILE')]) {
          sh 'aws sts get-caller-identity --query Arn --output text'
          sh 'terraform -chdir=infra/bootstrap init -input=false -lockfile=readonly && terraform -chdir=infra/bootstrap plan -input=false -out=bootstrap.tfplan'
          input message: 'Revisaste el plan y el costo del bucket de estado. ¿Autorizar su creación?', ok: 'Autorizar bootstrap'
          sh 'terraform -chdir=infra/bootstrap apply -input=false bootstrap.tfplan'
          sh 'test "$(terraform -chdir=infra/bootstrap output -raw bucket_estado)" = "$STATE_BUCKET"'
        }
      }
    }
    stage('Plan de producción') {
      when { expression { params.DESPLEGAR } }
      steps {
        withCredentials([file(credentialsId: 'cancha-go-aws', variable: 'AWS_CONFIG_FILE'), file(credentialsId: 'cancha-go-tfvars', variable: 'TFVARS_FILE')]) {
          sh 'npm ci --prefix backend --omit=dev'
          sh 'aws sts get-caller-identity --query Arn --output text'
          sh 'terraform -chdir=infra init -reconfigure -input=false -lockfile=readonly -backend-config="bucket=$STATE_BUCKET"'
          sh '''
            if [ "$ALCANCE" = "solo-grafana" ]; then
              terraform -chdir=infra plan -input=false -var-file="$TFVARS_FILE" -target=aws_iam_user.grafana_origen -target=aws_iam_access_key.grafana_origen -target=aws_iam_role.grafana -target=aws_iam_role_policy_attachment.grafana -out=produccion.tfplan
            elif [ "$ALCANCE" = "solo-presupuesto" ]; then
              terraform -chdir=infra plan -input=false -var-file="$TFVARS_FILE" -target=aws_budgets_budget.mensual -out=produccion.tfplan
            else
              terraform -chdir=infra plan -input=false -var-file="$TFVARS_FILE" -out=produccion.tfplan
            fi
          '''
          sh 'terraform -chdir=infra show -json produccion.tfplan | python scripts/resumir-plan.py --verificar-cuotas'
        }
      }
    }
    stage('Aprobación de producción') {
      when { expression { params.DESPLEGAR } }
      steps { input message: 'Revisaste cuenta, regiones, recursos, destrucciones y costos del plan. ¿Autorizar apply del alcance seleccionado (publicación solo para aplicación)?', ok: 'Autorizar producción' }
    }
    stage('Terraform apply') {
      when { expression { params.DESPLEGAR } }
      steps {
        withCredentials([file(credentialsId: 'cancha-go-aws', variable: 'AWS_CONFIG_FILE')]) {
          sh 'python scripts/verificar-ci.py'
          sh 'terraform -chdir=infra apply -input=false produccion.tfplan'
        }
      }
    }
    stage('Publicar frontend') {
      when { expression { params.DESPLEGAR && params.ALCANCE == 'aplicacion' } }
      steps {
        withCredentials([file(credentialsId: 'cancha-go-aws', variable: 'AWS_CONFIG_FILE')]) {
          sh 'aws s3 sync frontend "s3://$(terraform -chdir=infra output -raw bucket_web)" --delete --exclude config.js --exclude config.ejemplo.js'
        }
      }
    }
    stage('Invalidar CloudFront') {
      when { expression { params.DESPLEGAR && params.ALCANCE == 'aplicacion' } }
      steps {
        withCredentials([file(credentialsId: 'cancha-go-aws', variable: 'AWS_CONFIG_FILE')]) {
          sh 'aws cloudfront create-invalidation --distribution-id "$(terraform -chdir=infra output -raw distribucion_id)" --paths "/*" --query Invalidation.Id --output text > reports/invalidation-id.txt'
          sh 'aws cloudfront wait invalidation-completed --distribution-id "$(terraform -chdir=infra output -raw distribucion_id)" --id "$(cat reports/invalidation-id.txt)"'
        }
      }
    }
    stage('Prueba de humo') {
      when { expression { params.DESPLEGAR && params.ALCANCE == 'aplicacion' } }
      steps {
        withCredentials([file(credentialsId: 'cancha-go-aws', variable: 'AWS_CONFIG_FILE')]) {
          sh 'curl --fail --silent --show-error --retry 5 --retry-delay 10 "$(terraform -chdir=infra output -raw url_app)/api/health" > reports/health.json'
          sh 'python scripts/verificar-health.py reports/health.json'
        }
      }
    }
  }

  post {
    always {
      junit testResults: 'reports/*.xml', allowEmptyResults: true, keepLongStdio: false
      archiveArtifacts artifacts: 'reports/node.xml,reports/checkov.xml,reports/health.json', allowEmptyArchive: true
      sh 'rm -f infra/produccion.tfplan infra/bootstrap/bootstrap.tfplan'
    }
  }
}
