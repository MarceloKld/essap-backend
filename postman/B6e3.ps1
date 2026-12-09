. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()
$attente = @( "setTimeout(function () {}, 3000);" )

function Restaurer($role) {
    @( "pm.environment.set('accessToken', pm.environment.get('${role}Token'));", "pm.environment.set('accessExpireAt', pm.environment.get('${role}Expire'));" )
}
function Connexion($dossier, $role, $identifiant, $numero) {
    Req $dossier ("{0} - Connexion {1}" -f $numero, $identifiant) POST '/api/v1/auth/connexion' -SansAuth `
        -Corps @{ identifiant = $identifiant; motDePasse = $mdp } `
        -Tests @(
            (T-Statut 200),
            "if (j) { pm.environment.set('${role}Token', j.jetonAcces); pm.environment.set('${role}Expire', String(Date.now() + j.expireDansSecondes * 1000)); }"
        )
}
function Cle($nom) { @{ 'Idempotency-Key' = "$nom-{{suffixe}}" } }

# Les invariants : chaque analyse redonne le total consolide, les resultats sont coherents (tolerance : 1 centime)
$invariants = @'
var tol = 0.011;
function n(x) { return Number(x); }
function somme(l) { return l.reduce(function (s, x) { return s + n(x.equivalentUsd); }, 0); }
function sommeUsd(l) { return l.reduce(function (s, x) { return s + n(x.enUsd); }, 0); }
var c = j.consolide;
pm.expect(Math.abs(n(c.recettes) - n(c.depenses) - n(c.resultat))).to.be.below(tol);
j.parDevise.forEach(function (d) { pm.expect(Math.abs(n(d.recettes) - n(d.depenses) - n(d.resultat))).to.be.below(tol); });
pm.expect(Math.abs(somme(j.recettes.parCategorie) - n(c.recettes))).to.be.below(tol);
pm.expect(Math.abs(somme(j.recettes.parClasse) - n(c.recettes))).to.be.below(tol);
pm.expect(Math.abs(somme(j.recettes.parMode) - n(c.recettes))).to.be.below(tol);
pm.expect(Math.abs(somme(j.recettes.parNature) - n(c.recettes))).to.be.below(tol);
pm.expect(Math.abs(somme(j.depenses.parCategorie) - n(c.depenses))).to.be.below(tol);
pm.expect(Math.abs(somme(j.depenses.parMode) - n(c.depenses))).to.be.below(tol);
var usd = j.parDevise.filter(function (d) { return d.devise === 'USD'; })[0];
pm.expect(Math.abs(sommeUsd(j.recettes.parMode) - n(usd.recettes))).to.be.below(tol);
pm.expect(Math.abs(sommeUsd(j.depenses.parMode) - n(usd.depenses))).to.be.below(tol);
if (j.evolution.length > 0) {
  var r = j.evolution.reduce(function (s, e) { return s + n(e.recettes.equivalentUsd); }, 0);
  var d = j.evolution.reduce(function (s, e) { return s + n(e.depenses.equivalentUsd); }, 0);
  pm.expect(Math.abs(r - n(c.recettes))).to.be.below(tol);
  pm.expect(Math.abs(d - n(c.depenses))).to.be.below(tol);
}