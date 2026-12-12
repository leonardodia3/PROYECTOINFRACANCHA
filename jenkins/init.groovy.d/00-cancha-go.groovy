import jenkins.model.Jenkins
import jenkins.install.InstallState
import hudson.security.HudsonPrivateSecurityRealm
import hudson.security.FullControlOnceLoggedInAuthorizationStrategy
import org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject
import jenkins.branch.BranchSource
import jenkins.plugins.git.GitSCMSource
import jenkins.plugins.git.traits.BranchDiscoveryTrait
import com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger
import com.cloudbees.plugins.credentials.SystemCredentialsProvider
import com.cloudbees.plugins.credentials.CredentialsScope
import com.cloudbees.plugins.credentials.domains.Domain
import com.cloudbees.plugins.credentials.SecretBytes
import org.jenkinsci.plugins.plaincredentials.impl.FileCredentialsImpl

// Si falla la inicialización, el wizard seguro original sigue activo.
def instance = Jenkins.get()
def directory = new File('/run/cancha-go-secrets')
def password = new File(directory, 'admin_password').text.trim()
assert password.length() >= 24
HudsonPrivateSecurityRealm realm = new HudsonPrivateSecurityRealm(false)
realm.createAccount('admin', password)
instance.setSecurityRealm(realm)
def strategy = new FullControlOnceLoggedInAuthorizationStrategy()
strategy.setAllowAnonymousRead(false)
instance.setAuthorizationStrategy(strategy)
instance.setNumExecutors(1)
def store = SystemCredentialsProvider.getInstance().getStore()
['cancha-go-aws':'aws-credentials', 'cancha-go-tfvars':'terraform.tfvars'].each { id, filename ->
  def file = new File(directory, filename)
  if (file.exists()) {
    def credential = new FileCredentialsImpl(CredentialsScope.GLOBAL, id, 'Cancha Go: archivo privado local', filename, SecretBytes.fromBytes(file.bytes))
    def previous = store.getCredentials(Domain.global()).find { it.id == id }
    if (previous) store.updateCredentials(Domain.global(), previous, credential)
    else store.addCredentials(Domain.global(), credential)
  }
}
def job = instance.getItem('cancha-go')
if (job == null) {
  job = instance.createProject(WorkflowMultiBranchProject, 'cancha-go')
  def source = new GitSCMSource('https://github.com/leonardodia3/PROYECTOINFRACANCHA.git')
  source.setId('cancha-go-github')
  source.setTraits([new BranchDiscoveryTrait()])
  job.getSourcesList().add(new BranchSource(source))
  job.addTrigger(new PeriodicFolderTrigger('1h'))
  job.save()
}
instance.setInstallState(InstallState.INITIAL_SETUP_COMPLETED)
instance.save()
job.scheduleBuild2(0)
println('Cancha Go: seguridad, credenciales privadas y proyecto multibranch configurados')
