. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$naiss = '2005-04-20'
$lot = @()
$attente = @( "setTimeout(function () {}, 3000);" )
$script:n = 0
function Titre([string]$texte) { $script:n++; return ('{0:00} - {1}' -f $script:n, $texte) }
function Restaurer($role) {
    @( "pm.environment.set('accessToken', pm.environment.get('${role}Token'));", "pm.environment.set('accessExpireAt', String(Date.now() + 600000));" )
}
function Connexion($dossier, $role, $identifiant) {
    Req $dossier (Titre "Connexion $identifiant") POST '/api/v1/auth/connexion' -SansAuth `
        -Corps @{ identifiant = $identifiant; motDePasse = $mdp } `
        -Tests @(
            (T-Statut 200),
            "if (j) { pm.environment.set('${role}Token', j.jetonAcces); pm.environment.set('${role}Expire', String(Date.now() + j.expireDansSecondes * 1000)); }"
        )
}
function Cle($nom) { @{ 'Idempotency-Key' = "$nom-{{suffixe}}" } }
function Ident($lettre, $dn = $naiss) { @{ matricule = "{{matricule$lettre}}"; dateNaissance = $dn } }
function Proteger($niveau, $raison, $duree) { $c = @{ niveau = $niveau; raison = $raison }; if ($duree) { $c['dureeMinutes'] = $duree }; return $c }
function Etudiant($dossier, $lettre) {
    $r = @()
    $r += Req $dossier (Titre "Question anti-robot ($lettre)") GET '/api/v1/public/inscription/DEMO-LOCAL/captcha' -SansAuth `
        -Tests @(
            (T-Statut 200),
            "if (j) { var m = /(\d+)\s*\+\s*(\d+)/.exec(j.question); pm.environment.set('captchaJeton', j.jeton); pm.environment.set('captchaReponse', String(Number(m[1]) + Number(m[2]))); }"
        )
    $r += Req $dossier (Titre "Demande dinscription de $lettre") POST '/api/v1/public/inscription/DEMO-LOCAL' -SansAuth `
        -Avant $attente `
        -Corps @{
            nom = "Prot$lettre{{suffixe}}"; postnom = 'Postman'; prenom = 'B9b2'; sexe = 'F'; dateNaissance = $naiss
            etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = ('{{tel' + $lettre + '}}'); adresse = 'Gombe'
            contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
            dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
            classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
        } `
        -Tests @( (T-Statut 201) )
    $r += Req $dossier (Titre "Le SGAC retrouve la demande de $lettre") GET "/api/v1/demandes-inscription?statut=EN_ATTENTE&q=Prot$lettre{{suffixe}}" `
        -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), "if (j) { pm.environment.set('demandeId', j.donnees[0].id); }" )
    $r += Req $dossier (Titre "Le SGAC finalise $lettre") POST '/api/v1/demandes-inscription/{{demandeId}}/finaliser' `
        -Corps @{ piecesFournies = @('DIPLOME', 'IDENTITE'); faitA = 'Kinshasa' } `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('matricule$lettre', j.etudiant.matricule); }" )
    return $r
}
$indisponible = "pm.expect(pm.response.code).to.eql(503); pm.expect(j.code).to.eql('PORTAIL_INDISPONIBLE'); pm.expect(j.message).to.include('momentanément indisponible'); pm.expect(j.reessayerDansSecondes).to.be.a('number'); pm.expect(Number(pm.response.headers.get('Retry-After'))).to.be.at.least(1);"

# ---------- A. PREPARATION ----------
$lot += Req 'A. Preparation' (Titre 'Connexion superadmin') POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telX', '+2439' + s);"
    ) `
    -Corps @{ identifiant = 'superadmin'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('saToken', j.jetonAcces); pm.environment.set('saExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo'
$lot += Connexion 'A. Preparation' 'sgac' 'sgac.demo'
$lot += Connexion 'A. Preparation' 'budget' 'budget.demo'
$lot += Req 'A. Preparation' (Titre 'Remise a zero du mode protection (au cas ou un essai precedent sest arrete)') PUT '/api/v1/protection' `
    -Avant (Restaurer 'sa') -Corps (Proteger 'NORMAL' 'Remise a zero avant les tests') -Tests @( (T-Statut 200), (T-Verif 'Niveau normal' "pm.expect(j.niveau).to.eql('NORMAL'); pm.expect(j.source).to.eql('AUTO');") )
$lot += Etudiant 'A. Preparation' 'X'
$lot += Req 'A. Preparation' (Titre 'Guichet : identifiants des frais') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); }"
    )
$lot += Req 'A. Preparation' (Titre 'X : inscription 50 USD') POST '/api/v1/paiements' -Entetes (Cle 'px1') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' (Titre 'X : minerval 100 USD') POST '/api/v1/paiements' -Entetes (Cle 'px2') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisMinervalId}}'; montant = 100; devise = 'USD'; mode = 'ESPECES' } `
    -Tests @( (T-Statut 201), (T-Garder 'pMinervalId' 'j.id') )
$lot += Req 'A. Preparation' (Titre 'Le recu officiel de ce paiement (pour tester son PDF plus tard)') GET '/api/v1/recus?paiementId={{pMinervalId}}' `
    -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), "if (j) { pm.environment.set('recuId', j.donnees[0].id); }" )
$lot += Req 'A. Preparation' (Titre 'Connexion de X (espace connecte)') POST '/api/v1/auth/connexion-etudiant' -SansAuth `
    -Corps @{ matricule = '{{matriculeX}}'; dateNaissance = $naiss } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('etudiantToken', j.jetonAcces); pm.environment.set('etudiantExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )

# ---------- B. LA SURVEILLANCE ----------
$lot += Req 'B. Surveillance' (Titre 'Le Super Admin voit la surveillance') GET '/api/v1/surveillance' -Avant (Restaurer 'sa') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Niveau, seuils, mesures, cache, file, base, memoire et historique' "pm.expect(j.protection.niveau).to.eql('NORMAL'); pm.expect(j.protection.source).to.eql('AUTO'); pm.expect(j.protection.seuils.limite.rpsPortail).to.be.a('number'); ['rps', 'rpsPortail', 'p50Ms', 'p95Ms', 'p95PortailMs', 'retardBoucleMs', 'cpuPct', 'erreurs5xx', 'tropDeRequetes429', 'portailIndisponible503', 'requetes5min'].forEach(function (k) { pm.expect(j.mesures[k], k).to.be.a('number'); }); pm.expect(j.cache).to.have.property('tauxReussite'); pm.expect(j.file).to.have.property('enAttente'); pm.expect(j.base.ok).to.eql(true); pm.expect(j.base.latenceMs).to.be.a('number'); pm.expect(j.processus.memoireMo.rss).to.be.a('number'); pm.expect(j.historique.length).to.eql(15); pm.expect(j.historique[0]).to.have.property('p95Ms');"),
        (T-Verif 'Jamais mise en memoire' "pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store');")
    )
$lot += Req 'B. Surveillance' (Titre 'Le DG la voit aussi (lecture seule)') GET '/api/v1/surveillance' -Avant (Restaurer 'dg') -Tests @( (T-Statut 200) )
$lot += Req 'B. Surveillance' (Titre 'Le SGAC ne la voit PAS = 403') GET '/api/v1/surveillance' -Avant (Restaurer 'sgac') -Tests @( (T-Statut 403) )
$lot += Req 'B. Surveillance' (Titre 'Le Budget ne la voit PAS = 403') GET '/api/v1/surveillance' -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'B. Surveillance' (Titre 'Sans jeton = 401') GET '/api/v1/surveillance' -SansAuth -Tests @( (T-Statut 401) )

# ---------- C. LINTERRUPTEUR : SUPER ADMIN SEULEMENT ----------
$lot += Req 'C. Interrupteur' (Titre 'Le DG ne peut PAS forcer un niveau = 403') PUT '/api/v1/protection' -Avant (Restaurer 'dg') -Corps (Proteger 'BLOQUE' 'Essai du DG' 10) -Tests @( (T-Statut 403) )
$lot += Req 'C. Interrupteur' (Titre 'Le SGAC non plus = 403') PUT '/api/v1/protection' -Avant (Restaurer 'sgac') -Corps (Proteger 'BLOQUE' 'Essai du SGAC' 10) -Tests @( (T-Statut 403) )
$lot += Req 'C. Interrupteur' (Titre 'Le DG peut LIRE le niveau') GET '/api/v1/protection' -Avant (Restaurer 'dg') `
    -Tests @( (T-Statut 200), (T-Verif 'Normal, automatique' "pm.expect(j.niveau).to.eql('NORMAL'); pm.expect(j.source).to.eql('AUTO'); pm.expect(j.automatique.niveau).to.eql('NORMAL');") )
$lot += Req 'C. Interrupteur' (Titre 'Niveau inconnu = 400') PUT '/api/v1/protection' -Avant (Restaurer 'sa') -Corps (Proteger 'PANIQUE' 'Essai niveau inconnu' 10) -Tests @( (T-Statut 400) )
$lot += Req 'C. Interrupteur' (Titre 'Sans raison = 400') PUT '/api/v1/protection' -Corps @{ niveau = 'LIMITE' } -Tests @( (T-Statut 400) )
$lot += Req 'C. Interrupteur' (Titre 'Raison trop courte = 400') PUT '/api/v1/protection' -Corps (Proteger 'LIMITE' 'ok' 10) -Tests @( (T-Statut 400) )
$lot += Req 'C. Interrupteur' (Titre 'Duree de 0 minute = 400') PUT '/api/v1/protection' -Corps (Proteger 'LIMITE' 'Essai duree nulle' 0) -Tests @( (T-Statut 400) )
$lot += Req 'C. Interrupteur' (Titre 'Duree de plus de 24 heures = 400') PUT '/api/v1/protection' -Corps (Proteger 'LIMITE' 'Essai duree excessive' 5000) -Tests @( (T-Statut 400) )
$lot += Req 'C. Interrupteur' (Titre 'Propriete inconnue = 400') PUT '/api/v1/protection' -Corps @{ niveau = 'LIMITE'; raison = 'Essai propriete inconnue'; urgence = $true } -Tests @( (T-Statut 400) )

# ---------- D. NIVEAU LIMITE ----------
$lot += Req 'D. Niveau LIMITE' (Titre 'Le Super Admin force LIMITE pour 10 minutes') PUT '/api/v1/protection' -Corps (Proteger 'LIMITE' 'Test du niveau limite' 10) `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Limite, force a la main, avec sa raison et son expiration' "pm.expect(j.niveau).to.eql('LIMITE'); pm.expect(j.source).to.eql('MANUEL'); pm.expect(j.raison).to.eql('Test du niveau limite'); pm.expect(Date.parse(j.expireLe)).to.be.above(Date.now()); pm.expect(j.parId).to.be.a('string');")
    )
$lot += Req 'D. Niveau LIMITE' (Titre 'Le DG voit le niveau force') GET '/api/v1/protection' -Avant (Restaurer 'dg') `
    -Tests @( (T-Statut 200), (T-Verif 'LIMITE, manuel' "pm.expect(j.niveau).to.eql('LIMITE'); pm.expect(j.source).to.eql('MANUEL');") )
$lot += Req 'D. Niveau LIMITE' (Titre 'En LIMITE, le portail repond encore') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('recuXId', j.paiements[0].recu.id); }" )
for ($i = 1; $i -le 12; $i++) {
    $tests = @( (T-Verif 'Acceptee (200) ou limitee (429)' "pm.expect([200, 429]).to.include(pm.response.code);") )
    if ($i -eq 12) {
        $tests += (T-Verif 'La derniere est LIMITEE : au plus 10 par minute et par adresse en niveau LIMITE' "pm.expect(pm.response.code).to.eql(429); pm.expect(j.message).to.include('Réessayez dans quelques instants'); pm.expect(Number(pm.response.headers.get('Retry-After'))).to.be.at.least(1);")
    }
    $lot += Req 'D. Niveau LIMITE' (Titre "Rafale $i sur 12 en niveau LIMITE") POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') -Tests $tests
}

# ---------- E. NIVEAU BLOQUE : LE PORTAIL SE TAIT, LES SERVICES PRIORITAIRES CONTINUENT ----------
$lot += Req 'E. Niveau BLOQUE' (Titre 'Le Super Admin force BLOQUE') PUT '/api/v1/protection' -Avant (Restaurer 'sa') -Corps (Proteger 'BLOQUE' 'Test du niveau bloque' 10) `
    -Tests @( (T-Statut 200), (T-Verif 'Bloque, manuel' "pm.expect(j.niveau).to.eql('BLOQUE'); pm.expect(j.source).to.eql('MANUEL');") )
$lot += Req 'E. Niveau BLOQUE' (Titre 'Le portail public : 503 PORTAIL_INDISPONIBLE avec Retry-After') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 503), (T-Verif '503, code, message et delai' $indisponible) )
$lot += Req 'E. Niveau BLOQUE' (Titre 'Le recu numerique public : 503') POST '/api/v1/public/portail/recus/{{recuXId}}' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 503), (T-Verif '503' $indisponible) )
$lot += Req 'E. Niveau BLOQUE' (Titre 'La verification publique : 503') GET '/api/v1/public/verification/R-DM26-999999?c=AAAAAAAAAAAAAAAA' -SansAuth `
    -Tests @( (T-Statut 503), (T-Verif '503' $indisponible) )
$lot += Req 'E. Niveau BLOQUE' (Titre 'Lespace etudiant connecte (finances) : 503 aussi') GET '/api/v1/etudiant/finances' -Avant (Restaurer 'etudiant') `
    -Tests @( (T-Statut 503), (T-Verif '503' $indisponible) )
$lot += Req 'E. Niveau BLOQUE' (Titre 'PRIORITAIRE : la sante du serveur repond') GET '/api/v1/sante' -SansAuth -Tests @( (T-Statut 200), (T-Verif 'Tout va bien' "pm.expect(j.statut).to.eql('ok');") )
$lot += Req 'E. Niveau BLOQUE' (Titre 'PRIORITAIRE : la connexion etudiante marche (sinon on ne pourrait plus se connecter)') POST '/api/v1/auth/connexion-etudiant' -SansAuth `
    -Corps @{ matricule = '{{matriculeX}}'; dateNaissance = $naiss } -Tests @( (T-Statut 200) )
$lot += Connexion 'E. Niveau BLOQUE' 'budget' 'budget.demo'
$lot += Req 'E. Niveau BLOQUE' (Titre 'PRIORITAIRE : le guichet repond') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Le guichet donne la situation de X' "pm.expect(JSON.stringify(j)).to.include(pm.environment.get('matriculeX'));") )
$lot += Req 'E. Niveau BLOQUE' (Titre 'PRIORITAIRE : un paiement peut etre enregistre') POST '/api/v1/paiements' -Entetes (Cle 'px3') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisMinervalId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'E. Niveau BLOQUE' (Titre 'PRIORITAIRE : le recu officiel se genere en PDF') POST '/api/v1/recus/{{recuId}}/pdf?format=a4' -Avant (Restaurer 'sgac') `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai PDF' "pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'); pm.expect(pm.response.text().slice(0, 4)).to.eql('%PDF');") )
$lot += Req 'E. Niveau BLOQUE' (Titre 'La surveillance reste accessible et dit pourquoi') GET '/api/v1/surveillance' -Avant (Restaurer 'dg') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Niveau BLOQUE, manuel, avec sa raison' "pm.expect(j.protection.niveau).to.eql('BLOQUE'); pm.expect(j.protection.source).to.eql('MANUEL'); pm.expect(j.protection.raison).to.eql('Test du niveau bloque');"),
        (T-Verif 'Les refus sont comptes : au moins un 503 et un 429 sur 5 minutes' "pm.expect(j.mesures.portailIndisponible503).to.be.at.least(1); pm.expect(j.mesures.tropDeRequetes429).to.be.at.least(1);")
    )

# ---------- F. RETOUR A LA NORMALE ----------
$lot += Req 'F. Retour a la normale' (Titre 'Le Super Admin leve le mode force') PUT '/api/v1/protection' -Avant (Restaurer 'sa') -Corps (Proteger 'NORMAL' 'Fin des tests de protection') `
    -Tests @( (T-Statut 200), (T-Verif 'Normal, automatique' "pm.expect(j.niveau).to.eql('NORMAL'); pm.expect(j.source).to.eql('AUTO'); pm.expect(j.expireLe).to.eql(null); pm.expect(j.raison).to.eql(null);") )
$lot += Req 'F. Retour a la normale' (Titre 'Le portail repond de nouveau') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 200), (T-Verif 'Le paiement fait pendant le blocage est visible' "pm.expect(j.paiements.length).to.eql(3);") )
$lot += Req 'F. Retour a la normale' (Titre 'Le DG voit le retour a la normale') GET '/api/v1/protection' -Avant (Restaurer 'dg') `
    -Tests @( (T-Statut 200), (T-Verif 'Normal, automatique' "pm.expect(j.niveau).to.eql('NORMAL'); pm.expect(j.source).to.eql('AUTO');") )

Write-Host ("Requetes dans la collection : {0}" -f $lot.Count) -ForegroundColor Cyan
Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B9b-2a (mode protection et surveillance)' -Requetes $lot -Sortie 'postman/B9b2-Protection.postman_collection.json'