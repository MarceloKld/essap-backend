. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()
$attente = @( "setTimeout(function () {}, 3000);" )
$live = '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=L1&q={{suffixe}}'
$inst = '/api/v1/jury/instantanes/{{instantaneId}}'
$ligneJs = "var f = function (d) { return [d.matricule, d.nom, d.totalDu, d.totalPaye, d.reste, d.pourcentage, d.tranche, d.enOrdre, JSON.stringify(d.detteAncienne)]; };"
$pdfOk = "pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'); pm.expect(pm.response.text().slice(0, 4)).to.eql('%PDF'); pm.expect(pm.response.size().body).to.be.above(1500);"

function Restaurer($role) {
    @( "pm.environment.set('accessToken', pm.environment.get('${role}Token'));", "pm.environment.set('accessExpireAt', String(Date.now() + 600000));" )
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

# Cree un etudiant de L1 par le vrai parcours : question, demande, le SGAC la retrouve, puis la finalise
function Etudiant($dossier, $lettre, $debut) {
    $r = @()
    $r += Req $dossier ("{0} - Question anti-robot ({1})" -f $debut, $lettre) GET '/api/v1/public/inscription/DEMO-LOCAL/captcha' -SansAuth `
        -Tests @(
            (T-Statut 200),
            "if (j) { var m = /(\d+)\s*\+\s*(\d+)/.exec(j.question); pm.environment.set('captchaJeton', j.jeton); pm.environment.set('captchaReponse', String(Number(m[1]) + Number(m[2]))); }"
        )
    $r += Req $dossier ("{0} - Demande dinscription de {1}" -f ($debut + 1), $lettre) POST '/api/v1/public/inscription/DEMO-LOCAL' -SansAuth `
        -Avant $attente `
        -Corps @{
            nom = "Fige$lettre{{suffixe}}"; postnom = 'Postman'; prenom = 'B7b3'; sexe = 'F'; dateNaissance = '2005-04-20'
            etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = ('{{tel' + $lettre + '}}'); adresse = 'Gombe'
            contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
            dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
            classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
        } `
        -Tests @( (T-Statut 201) )
    $r += Req $dossier ("{0} - Le SGAC retrouve la demande de {1}" -f ($debut + 2), $lettre) GET "/api/v1/demandes-inscription?statut=EN_ATTENTE&q=Fige$lettre{{suffixe}}" `
        -Avant (Restaurer 'sgac') `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('demandeId', j.donnees[0].id); }" )
    $r += Req $dossier ("{0} - Le SGAC finalise {1}" -f ($debut + 3), $lettre) POST '/api/v1/demandes-inscription/{{demandeId}}/finaliser' `
        -Corps @{ piecesFournies = @('DIPLOME', 'IDENTITE'); faitA = 'Kinshasa' } `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('matricule$lettre', j.etudiant.matricule); }" )
    return $r
}

# ---------- A. PREPARATION : deux etudiants, A paie son inscription ----------
$lot += Req 'A. Preparation' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telA', '+2439' + s);",
        "pm.environment.set('telB', '+2439' + String((Number(s) + 1) % 100000000).padStart(8, '0'));",
        "pm.environment.set('telC', '+2439' + String((Number(s) + 2) % 100000000).padStart(8, '0'));",
        "var kin = new Date(Date.now() + 3600000);",
        "pm.environment.set('hier', new Date(kin.getTime() - 86400000).toISOString().slice(0, 10));",
        "pm.environment.set('demain', new Date(kin.getTime() + 86400000).toISOString().slice(0, 10));"
    ) `
    -Corps @{ identifiant = 'sgac.demo'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('sgacToken', j.jetonAcces); pm.environment.set('sgacExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '02'
$lot += Req 'A. Preparation' '03 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )
$lot += Req 'A. Preparation' '04 - Lannee scolaire active' GET '/api/v1/rapports/annuel' `
    -Entetes $hDemo -Tests @( (T-Statut 200), "if (j) { pm.environment.set('anneeId', String(j.periode.anneeScolaire.id)); }" )

$lot += Etudiant 'A. Preparation' 'A' 5
$lot += Etudiant 'A. Preparation' 'B' 9

$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '13'
$lot += Req 'A. Preparation' '14 - Fixer le taux a 2900' POST '/api/v1/taux-change' -Corps @{ taux = 2900; confirmer = $true } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' '15 - Guichet : identifiants des frais' GET '/api/v1/paiements/guichet?matricule={{matriculeA}}' `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); }"
    )
$lot += Req 'A. Preparation' '16 - A : inscription 50 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'fa1') -Corps @{ matricule = '{{matriculeA}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )

# ---------- B. ON FIGE ----------
$lot += Req 'B. On fige' '17 - La liste en direct, avant de figer : la reference' GET $live `
    -Avant (Restaurer 'sgac') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Deux etudiants, A a paye 50' "pm.expect(j.pagination.total).to.eql(2); var a = j.donnees.filter(function (d) { return d.matricule === pm.environment.get('matriculeA'); })[0]; pm.expect(a.totalPaye).to.eql('50.00');"),
        ($ligneJs + " pm.environment.set('liveAvant', JSON.stringify(j.donnees.map(f))); pm.environment.set('liveMeta', JSON.stringify({ totaux: j.totaux, statistiques: j.statistiques, seuils: j.seuils, taux: j.taux, fcNonConverti: j.fcNonConverti }));")
    )

$lot += Req 'B. On fige' '18 - Figer la classe L1 : Veille' POST '/api/v1/jury/instantanes' `
    -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'Veille {{suffixe}}' } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Un instantane avec son identifiant, son effectif et son auteur' "pm.expect(j.id).to.be.a('string'); pm.expect(j.libelle).to.eql('Veille ' + pm.environment.get('suffixe')); pm.expect(j.effectif).to.be.at.least(2); pm.expect(j.classe.code).to.eql('L1'); pm.expect(j.dateReference).to.eql(null); pm.expect(j.figePar.nomUtilisateur).to.eql('sgac.demo'); pm.expect(j.tauxPaiement).to.be.a('number'); pm.expect(j.enOrdre).to.be.a('number');"),
        (T-Garder 'instantaneId' 'j.id')
    )

$lot += Req 'B. On fige' '19 - Le meme nom pour la meme classe et la meme annee = 409' POST '/api/v1/jury/instantanes' `
    -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'Veille {{suffixe}}' } `
    -Tests @( (T-Statut 409), (T-Verif 'Message : nom' "pm.expect(j.message).to.include('nom');") )

$lot += Req 'B. On fige' '20 - Figer la situation de la VEILLE : Hier' POST '/api/v1/jury/instantanes' `
    -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'Hier {{suffixe}}'; dateReference = '{{hier}}' } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'La date de reference est gardee' "pm.expect(j.dateReference).to.eql(pm.environment.get('hier'));"),
        (T-Garder 'instantaneHierId' 'j.id')
    )

# ---------- C. APRES : LE REEL CHANGE, LINSTANTANE NON ----------
$lot += Req 'C. Le reel change, pas linstantane' '21 - Linstantane, relu tout de suite, est la liste de lepoque' GET ($inst + '?q={{suffixe}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Les lignes sont celles de la liste en direct dalors' ($ligneJs + " pm.expect(JSON.stringify(j.donnees.map(f))).to.eql(pm.environment.get('liveAvant'));")),
        (T-Verif 'Totaux, statistiques, seuils et taux identiques' "var m = JSON.parse(pm.environment.get('liveMeta')); pm.expect(j.totaux).to.eql(m.totaux); pm.expect(j.statistiques).to.eql(m.statistiques); pm.expect(j.seuils).to.eql(m.seuils); pm.expect(j.taux).to.eql(m.taux); pm.expect(j.fcNonConverti).to.eql(m.fcNonConverti);"),
        (T-Verif 'Les reperes de linstantane' "pm.expect(j.instantane.libelle).to.eql('Veille ' + pm.environment.get('suffixe')); pm.expect(j.instantane.figeLe).to.be.a('string'); pm.expect(j.instantane.figePar).to.be.a('string'); pm.expect(j.instantane.id).to.eql(pm.environment.get('instantaneId')); pm.expect(j.classe.code).to.eql('L1');")
    )

$lot += Req 'C. Le reel change, pas linstantane' '22 - Le Budget encaisse 100 USD de minerval pour A' POST '/api/v1/paiements' `
    -Avant (Restaurer 'budget') `
    -Entetes (Cle 'fa2') -Corps @{ matricule = '{{matriculeA}}'; fraisId = '{{fraisMinervalId}}'; montant = 100; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )

$lot += Connexion 'C. Le reel change, pas linstantane' 'sgac' 'sgac.demo' '22b'
$lot += Etudiant 'C. Le reel change, pas linstantane' 'C' 23

$lot += Req 'C. Le reel change, pas linstantane' '27 - La liste en direct a change : A a paye 150, et C est arrive' GET $live `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Trois etudiants, A a paye 150' "pm.expect(j.pagination.total).to.eql(3); var a = j.donnees.filter(function (d) { return d.matricule === pm.environment.get('matriculeA'); })[0]; pm.expect(a.totalPaye).to.eql('150.00');")
    )

$lot += Req 'C. Le reel change, pas linstantane' '28 - LINSTANTANE na PAS bouge : A a toujours paye 50, et C nexiste pas' GET ($inst + '?q={{suffixe}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Exactement la liste de lepoque' ($ligneJs + " pm.expect(JSON.stringify(j.donnees.map(f))).to.eql(pm.environment.get('liveAvant'));")),
        (T-Verif 'Deux etudiants, A a 50.00, C absent' "pm.expect(j.pagination.total).to.eql(2); var a = j.donnees.filter(function (d) { return d.matricule === pm.environment.get('matriculeA'); })[0]; pm.expect(a.totalPaye).to.eql('50.00'); pm.expect(j.donnees.map(function (d) { return d.matricule; })).to.not.include(pm.environment.get('matriculeC'));")
    )

$lot += Req 'C. Le reel change, pas linstantane' '29 - Linstantane de la veille : personne navait encore paye' GET ('/api/v1/jury/instantanes/{{instantaneHierId}}?q={{suffixe}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Situation de la veille : 0 paye pour tous' "pm.expect(j.dateReference).to.eql(pm.environment.get('hier')); pm.expect(j.pagination.total).to.eql(2); pm.expect(j.donnees.every(function (d) { return d.totalPaye === '0.00' && d.tranche === 'AUCUN_PAIEMENT' && d.pourcentage === 0; })).to.eql(true);")
    )

# ---------- D. LES FILTRES SUR LES DONNEES FIGEES ----------
$lot += Req 'D. Filtres sur le fige' '30 - Statut AUCUN : B seulement (A a paye 50)' GET ($inst + '?q={{suffixe}}&statut=AUCUN') `
    -Tests @( (T-Statut 200), (T-Verif 'Seulement B' "pm.expect(j.donnees.map(function (d) { return d.matricule; })).to.eql([pm.environment.get('matriculeB')]); pm.expect(j.filtre.libelleStatut).to.eql('Aucun paiement'); pm.expect(j.totaux.totalPaye).to.eql('0.00');") )
$lot += Req 'D. Filtres sur le fige' '31 - Statut MOINS_BAS : A (14 %) et B (0 %)' GET ($inst + '?q={{suffixe}}&statut=MOINS_BAS') `
    -Tests @( (T-Statut 200), (T-Verif 'Les deux' "pm.expect(j.pagination.total).to.eql(2);") )
$lot += Req 'D. Filtres sur le fige' '32 - Statut AU_MOINS_BAS : personne' GET ($inst + '?q={{suffixe}}&statut=AU_MOINS_BAS') `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0); pm.expect(j.totaux.etudiants).to.eql(0);") )
$lot += Req 'D. Filtres sur le fige' '33 - Sexe M : aucun' GET ($inst + '?q={{suffixe}}&sexe=M') -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )
$lot += Req 'D. Filtres sur le fige' '34 - Sexe F : les deux' GET ($inst + '?q={{suffixe}}&sexe=F') -Tests @( (T-Statut 200), (T-Verif 'Deux' "pm.expect(j.pagination.total).to.eql(2);") )
$lot += Req 'D. Filtres sur le fige' '35 - Tri par pourcentage : B (0 %) puis A' GET ($inst + '?q={{suffixe}}&tri=pourcentage') `
    -Tests @( (T-Statut 200), (T-Verif 'B puis A' "pm.expect(j.donnees[0].matricule).to.eql(pm.environment.get('matriculeB')); pm.expect(j.donnees[1].matricule).to.eql(pm.environment.get('matriculeA'));") )
$lot += Req 'D. Filtres sur le fige' '36 - Pagination : une ligne par page, total 2' GET ($inst + '?q={{suffixe}}&limite=1&page=2') `
    -Tests @( (T-Statut 200), (T-Verif 'Une ligne, total 2, les totaux couvrent la selection' "pm.expect(j.donnees.length).to.eql(1); pm.expect(j.pagination.total).to.eql(2); pm.expect(j.totaux.etudiants).to.eql(2);") )
$lot += Req 'D. Filtres sur le fige' '37 - Dette ancienne : aucun (ils sont nouveaux)' GET ($inst + '?q={{suffixe}}&detteAncienne=true') `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )
$lot += Req 'D. Filtres sur le fige' '38 - Statut inconnu = 400' GET ($inst + '?statut=VOL') -Tests @( (T-Statut 400) )
$lot += Req 'D. Filtres sur le fige' '39 - La liste daffichage figee : sans aucun montant' GET ($inst + '/affichage') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'A et B ne sont pas en ordre, C est absent' "var m = j.nonEnOrdre.map(function (x) { return x.matricule; }); pm.expect(m).to.include(pm.environment.get('matriculeA')); pm.expect(m).to.include(pm.environment.get('matriculeB')); pm.expect(m.concat(j.enOrdre.map(function (x) { return x.matricule; }))).to.not.include(pm.environment.get('matriculeC'));"),
        (T-Verif 'Les effectifs retombent, le titre rappelle linstantane, aucun montant' "pm.expect(j.effectifs.total).to.eql(j.enOrdre.length + j.nonEnOrdre.length); pm.expect(j.titre).to.include('instantané'); pm.expect(j.titre).to.include('Veille'); var t = JSON.stringify(j); pm.expect(t).to.not.include('totalDu'); pm.expect(t).to.not.include('totalPaye'); pm.expect(j.enOrdre.concat(j.nonEnOrdre).every(function (x) { return Object.keys(x).sort().join() === 'matricule,nom'; })).to.eql(true);")
    )

# ---------- E. LA LISTE DES INSTANTANES ET LES REFUS ----------
$lot += Req 'E. Liste et refus' '40 - Les instantanes de L1 de cet essai, du plus recent au plus ancien' GET '/api/v1/jury/instantanes?anneeId={{anneeId}}&classeCode=L1&q={{suffixe}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Deux, Hier (cree apres) en premier' "pm.expect(j.pagination.total).to.eql(2); pm.expect(j.donnees[0].libelle).to.eql('Hier ' + pm.environment.get('suffixe')); pm.expect(j.donnees[1].libelle).to.eql('Veille ' + pm.environment.get('suffixe'));"),
        (T-Verif 'Qui, quand, quelle classe, quelle date' "var h = j.donnees[0]; pm.expect(h.dateReference).to.eql(pm.environment.get('hier')); pm.expect(h.figePar.nomUtilisateur).to.eql('sgac.demo'); pm.expect(Date.now() - Date.parse(h.figeLe)).to.be.below(600000); pm.expect(h.annee.libelle).to.be.a('string'); pm.expect(h.classe.code).to.eql('L1'); pm.expect(j.donnees[1].dateReference).to.eql(null); pm.expect(h.effectif).to.be.at.least(2);")
    )
$lot += Req 'E. Liste et refus' '41 - Instantane inconnu = 404' GET '/api/v1/jury/instantanes/00000000-0000-4000-8000-000000000000' -Tests @( (T-Statut 404) )
$lot += Req 'E. Liste et refus' '42 - Identifiant mal forme = 400' GET '/api/v1/jury/instantanes/pas-un-uuid' -Tests @( (T-Statut 400) )
$lot += Req 'E. Liste et refus' '43 - Sans nom = 400' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1' } -Tests @( (T-Statut 400) )
$lot += Req 'E. Liste et refus' '44 - Nom trop court = 400' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'ab' } -Tests @( (T-Statut 400) )
$lot += Req 'E. Liste et refus' '45 - Classe inconnue = 400' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'Z9'; libelle = 'Essai classe' } -Tests @( (T-Statut 400) )
$lot += Req 'E. Liste et refus' '46 - Annee inconnue = 404' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = 999999; classeCode = 'L1'; libelle = 'Essai annee' } -Tests @( (T-Statut 404) )
$lot += Req 'E. Liste et refus' '47 - Date de reference dans le futur = 400' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'Essai futur'; dateReference = '{{demain}}' } -Tests @( (T-Statut 400) )
$lot += Req 'E. Liste et refus' '48 - Sans annee = 400' POST '/api/v1/jury/instantanes' -Corps @{ classeCode = 'L1'; libelle = 'Essai sans annee' } -Tests @( (T-Statut 400) )

# ---------- F. EXPORTS DE LINSTANTANE ----------
$lot += Req 'F. Exports' '49 - Excel de linstantane' GET ($inst + '/excel') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un fichier Excel' "pm.expect(pm.response.headers.get('Content-Type')).to.include('spreadsheetml'); pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000);"),
        (T-Verif 'Le nom du fichier porte le nom de linstantane' "var cd = pm.response.headers.get('Content-Disposition'); pm.expect(cd).to.include('attachment'); pm.expect(cd).to.include('liste-jury-L1-'); pm.expect(cd).to.include('-instantane-Veille-'); pm.expect(cd).to.include('.xlsx');")
    )
$lot += Req 'F. Exports' '50 - Word de linstantane (statut AUCUN)' GET ($inst + '/word?statut=AUCUN') `
    -Tests @( (T-Statut 200), (T-Verif 'Un fichier Word' "pm.expect(pm.response.headers.get('Content-Type')).to.include('wordprocessingml'); pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000); pm.expect(pm.response.headers.get('Content-Disposition')).to.include('-instantane-Veille-');") )
$lot += Req 'F. Exports' '51 - PDF de linstantane' GET ($inst + '/pdf') `
    -Tests @( (T-Statut 200), (T-Verif 'Un PDF' $pdfOk), (T-Verif 'Nom' "pm.expect(pm.response.headers.get('Content-Disposition')).to.include('-instantane-Veille-'); pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store');") )
$lot += Req 'F. Exports' '52 - Liste daffichage de linstantane en PDF' GET ($inst + '/affichage/pdf') `
    -Tests @( (T-Statut 200), (T-Verif 'Un PDF' $pdfOk), (T-Verif 'Nom affichage-L1-...-instantane-Veille' "var cd = pm.response.headers.get('Content-Disposition'); pm.expect(cd).to.include('affichage-L1-'); pm.expect(cd).to.include('-instantane-Veille-');") )
$lot += Req 'F. Exports' '53 - Export dun instantane inconnu = 404' GET '/api/v1/jury/instantanes/00000000-0000-4000-8000-000000000000/pdf' -Tests @( (T-Statut 404) )

$lot += Req 'F. Exports' '54 - Le journal des exports (DG) : ces 4 exports, avec le nom de linstantane' GET '/api/v1/jury/exports?limite=4' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Dans lordre : affichage PDF, PDF, Word, Excel' "var s = j.donnees; pm.expect(s.length).to.eql(4); pm.expect(s.map(function (e) { return e.format; })).to.eql(['pdf', 'pdf', 'docx', 'xlsx']); pm.expect(s.map(function (e) { return e.type; })).to.eql(['AFFICHAGE', 'LISTE', 'LISTE', 'LISTE']);"),
        (T-Verif 'Chaque trace nomme linstantane, son auteur et son filtre' "var nom = 'Veille ' + pm.environment.get('suffixe'); pm.expect(j.donnees.every(function (e) { return e.instantane === nom && e.utilisateur.nomUtilisateur === 'sgac.demo' && e.classe === 'L1'; })).to.eql(true); pm.expect(j.donnees[2].filtre.statut).to.eql('AUCUN');")
    )

# ---------- G. ROLES ET ISOLATION ----------
$lot += Req 'G. Roles et isolation' '55 - Le Budget ne voit PAS les instantanes = 403' GET '/api/v1/jury/instantanes' -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'G. Roles et isolation' '56 - Le Budget ne fige PAS = 403' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'Tentative du Budget' } -Tests @( (T-Statut 403) )
$lot += Req 'G. Roles et isolation' '57 - Le Budget ne lit PAS un instantane = 403' GET $inst -Tests @( (T-Statut 403) )
$lot += Req 'G. Roles et isolation' '58 - SANS jeton = 401' GET '/api/v1/jury/instantanes' -SansAuth -Tests @( (T-Statut 401) )

$lot += Req 'G. Roles et isolation' '59 - Le DG voit les instantanes (en choisissant linstitut)' GET '/api/v1/jury/instantanes?q={{suffixe}}' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Deux' "pm.expect(j.pagination.total).to.eql(2);") )

$lot += Connexion 'G. Roles et isolation' 'demob' 'sgac.demob' '60'
$lot += Req 'G. Roles et isolation' '61 - Un autre institut ne lit pas cet instantane = 404' GET $inst -Tests @( (T-Statut 404) )
$lot += Req 'G. Roles et isolation' '62 - Sa liste ne contient rien de DEMO-LOCAL' GET '/api/v1/jury/instantanes?anneeId={{anneeId}}' -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )
$lot += Req 'G. Roles et isolation' '63 - Il ne peut pas exporter cet instantane = 404' GET ($inst + '/excel') -Tests @( (T-Statut 404) )
$lot += Req 'G. Roles et isolation' '64 - Il ne peut pas figer une annee de DEMO-LOCAL = 404' POST '/api/v1/jury/instantanes' -Corps @{ anneeId = '{{anneeId}}'; classeCode = 'L1'; libelle = 'Intrus' } -Tests @( (T-Statut 404) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B7b-3 (instantanes figes de laide aux jurys)' -Requetes $lot -Sortie 'postman/B7b3-Instantanes.postman_collection.json'