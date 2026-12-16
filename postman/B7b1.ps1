. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()
$attente = @( "setTimeout(function () {}, 3000);" )
$defauts = @{ bas = 50; moyen = 80; haut = 90; ordre = 100 }
$liste = '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=L1&q={{suffixe}}'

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

# Compare le resultat d'un filtre a ce qu'il DOIT donner d'apres la liste sans filtre (la reference : variable baseline)
function VerifFiltre($titre, $regle) {
    T-Verif $titre ("var b = JSON.parse(pm.environment.get('baseline')); var attendu = b.filter(function (x) { return " + $regle + "; }).map(function (x) { return x.m; }).sort(); var recu = j.donnees.map(function (d) { return d.matricule; }).sort(); pm.expect(recu).to.eql(attendu);")
}

# Cree un etudiant de L1 par le vrai parcours : question, demande, le SGAC la retrouve, puis la finalise
function Etudiant($lettre, $debut) {
    $r = @()
    $r += Req 'A. Preparation' ("{0} - Question anti-robot ({1})" -f $debut, $lettre) GET '/api/v1/public/inscription/DEMO-LOCAL/captcha' -SansAuth `
        -Tests @(
            (T-Statut 200),
            "if (j) { var m = /(\d+)\s*\+\s*(\d+)/.exec(j.question); pm.environment.set('captchaJeton', j.jeton); pm.environment.set('captchaReponse', String(Number(m[1]) + Number(m[2]))); }"
        )
    $r += Req 'A. Preparation' ("{0} - Demande dinscription de {1}" -f ($debut + 1), $lettre) POST '/api/v1/public/inscription/DEMO-LOCAL' -SansAuth `
        -Avant $attente `
        -Corps @{
            nom = "Jury$lettre{{suffixe}}"; postnom = 'Postman'; prenom = 'B7b'; sexe = 'F'; dateNaissance = '2005-04-20'
            etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = ('{{tel' + $lettre + '}}'); adresse = 'Gombe'
            contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
            dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
            classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
        } `
        -Tests @( (T-Statut 201) )
    $r += Req 'A. Preparation' ("{0} - Le SGAC retrouve la demande de {1}" -f ($debut + 2), $lettre) GET "/api/v1/demandes-inscription?statut=EN_ATTENTE&q=Jury$lettre{{suffixe}}" `
        -Avant (Restaurer 'sgac') `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('demandeId', j.donnees[0].id); }" )
    $r += Req 'A. Preparation' ("{0} - Le SGAC finalise {1}" -f ($debut + 3), $lettre) POST '/api/v1/demandes-inscription/{{demandeId}}/finaliser' `
        -Corps @{ piecesFournies = @('DIPLOME', 'IDENTITE'); faitA = 'Kinshasa' } `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('matricule$lettre', j.etudiant.matricule); }" )
    return $r
}

# ---------- A. PREPARATION ----------
$lot += Req 'A. Preparation' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telA', '+2439' + s);",
        "pm.environment.set('telB', '+2439' + String((Number(s) + 1) % 100000000).padStart(8, '0'));",
        "pm.environment.set('telC', '+2439' + String((Number(s) + 2) % 100000000).padStart(8, '0'));",
        "pm.environment.set('telD', '+2439' + String((Number(s) + 3) % 100000000).padStart(8, '0'));",
        "var kin = new Date(Date.now() + 3600000);",
        "pm.environment.set('aujourdhui', kin.toISOString().slice(0, 10));",
        "pm.environment.set('hier', new Date(kin.getTime() - 86400000).toISOString().slice(0, 10));"
    ) `
    -Corps @{ identifiant = 'sgac.demo'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('sgacToken', j.jetonAcces); pm.environment.set('sgacExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '02'

$lot += Req 'A. Preparation' '03 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

$lot += Req 'A. Preparation' '04 - Remise des seuils par defaut (au cas ou un essai precedent sest arrete)' PUT '/api/v1/jury/parametres' `
    -Entetes $hDemo -Corps $defauts `
    -Tests @( (T-Statut 200), (T-Verif 'Seuils par defaut' "pm.expect(j.seuils).to.eql({ bas: 50, moyen: 80, haut: 90, ordre: 100 });") )

$lot += Req 'A. Preparation' '05 - Lannee scolaire active' GET '/api/v1/rapports/annuel' `
    -Entetes $hDemo -Tests @( (T-Statut 200), "if (j) { pm.environment.set('anneeId', String(j.periode.anneeScolaire.id)); }" )

$lot += Req 'A. Preparation' '06 - Lannee 2025-2026 (celle des dettes anciennes)' GET '/api/v1/dettes?q=DM250902' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        "if (j) { var a = j.donnees[0].annees.filter(function (x) { return x.annee === '2025-2026'; })[0]; pm.environment.set('annee2025Id', String(a.anneeId)); }"
    )

$lot += Etudiant 'A' 7
$lot += Etudiant 'B' 11
$lot += Etudiant 'C' 15
$lot += Etudiant 'D' 19

$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '23'

$lot += Req 'A. Preparation' '24 - Fixer le taux a 2900' POST '/api/v1/taux-change' -Corps @{ taux = 2900; confirmer = $true } -Tests @( (T-Statut 201) )

$lot += Req 'A. Preparation' '25 - Guichet : identifiants des frais' GET '/api/v1/paiements/guichet?matricule={{matriculeA}}' `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); }"
    )

$lot += Req 'A. Preparation' '26 - B : inscription 50 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'jb1') -Corps @{ matricule = '{{matriculeB}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' '27 - C : inscription 50 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'jc1') -Corps @{ matricule = '{{matriculeC}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' '28 - C : minerval 200 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'jc2') -Corps @{ matricule = '{{matriculeC}}'; fraisId = '{{fraisMinervalId}}'; montant = 200; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' '29 - D : inscription 50 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'jd1') -Corps @{ matricule = '{{matriculeD}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' '30 - D : minerval 300 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'jd2') -Corps @{ matricule = '{{matriculeD}}'; fraisId = '{{fraisMinervalId}}'; montant = 300; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )

# ---------- B. LA LISTE : REFERENCE, FILTRES, TRI, PAGINATION ----------
$lot += Req 'B. La liste' '31 - La liste de L1 (les 4 etudiants de test) : la reference' GET $liste `
    -Avant (Restaurer 'sgac') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Quatre etudiants, tries par nom (A a D)' "pm.expect(j.pagination.total).to.eql(4); pm.expect(j.donnees.map(function (d) { return d.nom.toLowerCase().slice(0, 5); })).to.eql(['jurya', 'juryb', 'juryc', 'juryd']);"),
        (T-Verif 'Ce que chacun a paye : 0, 50, 250, 350' "var att = {}; att[pm.environment.get('matriculeA')] = '0.00'; att[pm.environment.get('matriculeB')] = '50.00'; att[pm.environment.get('matriculeC')] = '250.00'; att[pm.environment.get('matriculeD')] = '350.00'; pm.expect(j.donnees.every(function (d) { return d.totalPaye === att[d.matricule]; })).to.eql(true);"),
        (T-Verif 'Coherence : reste = du - paye, pourcentage = paye / du (tronque)' "pm.expect(j.donnees.every(function (d) { var du = Math.round(Number(d.totalDu) * 100); var pa = Math.round(Number(d.totalPaye) * 100); return du > 0 && Math.abs(Number(d.reste) - (du - pa) / 100) < 0.005 && d.pourcentage === Math.floor(pa * 1000 / du) / 10; })).to.eql(true);"),
        (T-Verif 'Totaux de la selection : 650.00 payes, 4 etudiants' "pm.expect(j.totaux.etudiants).to.eql(4); pm.expect(j.totaux.totalPaye).to.eql('650.00'); var du = j.donnees.reduce(function (s, d) { return s + Math.round(Number(d.totalDu) * 100); }, 0); pm.expect(Math.round(Number(j.totaux.totalDu) * 100)).to.eql(du);"),
        (T-Verif 'Statistiques de la classe, coherentes' "var s = j.statistiques; pm.expect(s.effectif).to.be.at.least(4); pm.expect(s.enOrdre.nombre + s.nonEnOrdre.nombre).to.eql(s.effectif); pm.expect(s.auMoinsHaut.nombre).to.be.at.most(s.auMoinsMoyen.nombre); pm.expect(s.auMoinsMoyen.nombre).to.be.at.most(s.auMoinsBas.nombre); pm.expect(s.auMoinsBas.nombre).to.be.at.most(s.effectif); pm.expect(s.aucunPaiement.nombre).to.be.at.most(s.moinsBas.nombre); pm.expect(s.financier.pourcentage).to.be.a('number');"),
        (T-Verif 'Reperes : classe, annee, seuils par defaut, aucun filtre' "pm.expect(j.classe.code).to.eql('L1'); pm.expect(j.anneeScolaire.libelle).to.be.a('string'); pm.expect(j.seuils).to.eql({ bas: 50, moyen: 80, haut: 90, ordre: 100 }); pm.expect(j.filtre.statut).to.eql(null); pm.expect(j.dateReference).to.eql(null); pm.expect(j.fcNonConverti).to.eql(false);"),
        "if (j) { pm.environment.set('baseline', JSON.stringify(j.donnees.map(function (d) { return { m: d.matricule, p: d.pourcentage, paye: Number(d.totalPaye) }; }))); }"
    )

$lot += Req 'B. La liste' '32 - Statut AUCUN : ceux qui nont rien paye' GET ($liste + '&statut=AUCUN') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux dont le paye est 0' 'x.paye === 0'), (T-Verif 'Le filtre est rappele' "pm.expect(j.filtre.statut).to.eql('AUCUN'); pm.expect(j.filtre.libelleStatut).to.eql('Aucun paiement');") )
$lot += Req 'B. La liste' '33 - Statut MOINS_BAS : moins de 50 %' GET ($liste + '&statut=MOINS_BAS') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux a moins de 50 %' 'x.p < 50') )
$lot += Req 'B. La liste' '34 - Statut AU_MOINS_BAS : au moins 50 %' GET ($liste + '&statut=AU_MOINS_BAS') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux a 50 % et plus' 'x.p >= 50') )
$lot += Req 'B. La liste' '35 - Statut AU_MOINS_MOYEN : au moins 80 %' GET ($liste + '&statut=AU_MOINS_MOYEN') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux a 80 % et plus' 'x.p >= 80') )
$lot += Req 'B. La liste' '36 - Statut AU_MOINS_HAUT : au moins 90 %' GET ($liste + '&statut=AU_MOINS_HAUT') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux a 90 % et plus' 'x.p >= 90') )
$lot += Req 'B. La liste' '37 - Statut EN_ORDRE : 100 %' GET ($liste + '&statut=EN_ORDRE') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux a 100 %' 'x.p >= 100'), (T-Verif 'Tous marques en ordre' "pm.expect(j.donnees.every(function (d) { return d.enOrdre === true && d.tranche === 'EN_ORDRE'; })).to.eql(true);") )
$lot += Req 'B. La liste' '38 - Statut NON_EN_ORDRE : moins de 100 %' GET ($liste + '&statut=NON_EN_ORDRE') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux a moins de 100 %' 'x.p < 100'), (T-Verif 'A, B et C sont toujours non en ordre' "var m = j.donnees.map(function (d) { return d.matricule; }); [pm.environment.get('matriculeA'), pm.environment.get('matriculeB'), pm.environment.get('matriculeC')].forEach(function (x) { pm.expect(m).to.include(x); });") )
$lot += Req 'B. La liste' '39 - Fourchette libre : de 40 % a 80 %' GET ($liste + '&pourcentageMin=40&pourcentageMax=80') `
    -Tests @( (T-Statut 200), (VerifFiltre 'Exactement ceux entre 40 % et 80 %' 'x.p >= 40 && x.p <= 80'), (T-Verif 'Fourchette rappelee' "pm.expect(j.filtre.pourcentageMin).to.eql(40); pm.expect(j.filtre.pourcentageMax).to.eql(80);") )

$lot += Req 'B. La liste' '40 - Sexe F : les quatre' GET ($liste + '&sexe=F') -Tests @( (T-Statut 200), (T-Verif 'Quatre' "pm.expect(j.pagination.total).to.eql(4);") )
$lot += Req 'B. La liste' '41 - Sexe M : aucun' GET ($liste + '&sexe=M') -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0); pm.expect(j.totaux.etudiants).to.eql(0);") )
$lot += Req 'B. La liste' '42 - Dette ancienne : aucun (ils sont nouveaux)' GET ($liste + '&detteAncienne=true') -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )

$lot += Req 'B. La liste' '43 - Tri par pourcentage : les moins payes dabord' GET ($liste + '&tri=pourcentage') `
    -Tests @( (T-Statut 200), (T-Verif 'Ordre croissant' "var p = j.donnees.map(function (d) { return d.pourcentage; }); pm.expect(p.every(function (v, i) { return i === 0 || p[i - 1] <= v; })).to.eql(true); pm.expect(j.donnees[0].matricule).to.eql(pm.environment.get('matriculeA'));") )
$lot += Req 'B. La liste' '44 - Tri par reste : les plus endettes dabord' GET ($liste + '&tri=reste') `
    -Tests @( (T-Statut 200), (T-Verif 'Ordre decroissant' "var r = j.donnees.map(function (d) { return Number(d.reste); }); pm.expect(r.every(function (v, i) { return i === 0 || r[i - 1] >= v; })).to.eql(true);") )

$lot += Req 'B. La liste' '45 - Pagination : 2 lignes par page, mais les totaux couvrent les 4' GET ($liste + '&limite=2&page=2') `
    -Tests @( (T-Statut 200), (T-Verif 'Deux lignes, total 4, totaux sur toute la selection' "pm.expect(j.donnees.length).to.eql(2); pm.expect(j.pagination.total).to.eql(4); pm.expect(j.totaux.etudiants).to.eql(4); pm.expect(j.totaux.totalPaye).to.eql('650.00');") )

$lot += Req 'B. La liste' '46 - Sans annee = 400' GET '/api/v1/jury/liste?classeCode=L1' -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '47 - Sans classe = 400' GET '/api/v1/jury/liste?anneeId={{anneeId}}' -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '48 - Statut inconnu = 400' GET ($liste + '&statut=VOL') -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '49 - Pourcentage minimum de 150 = 400' GET ($liste + '&pourcentageMin=150') -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '50 - Sexe X = 400' GET ($liste + '&sexe=X') -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '51 - Date de reference dans le futur = 400' GET ($liste + '&dateReference=2099-01-01') -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '52 - Date de reference mal ecrite = 400' GET ($liste + '&dateReference=hier') -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '53 - Classe inconnue = 400' GET '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=Z9' -Tests @( (T-Statut 400) )
$lot += Req 'B. La liste' '54 - Annee inconnue = 404' GET '/api/v1/jury/liste?anneeId=999999&classeCode=L1' -Tests @( (T-Statut 404) )

# ---------- C. STATISTIQUES ----------
$lot += Req 'C. Statistiques' '55 - Toutes les classes de lannee' GET '/api/v1/jury/statistiques?anneeId={{anneeId}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Les classes L1 et L2, et le total est la somme des classes' "var codes = j.parClasse.map(function (c) { return c.classe; }); pm.expect(codes).to.include.members(['L1', 'L2']); pm.expect(j.total.effectif).to.eql(j.parClasse.reduce(function (t, c) { return t + c.effectif; }, 0));"),
        (T-Verif 'Chaque classe : en ordre + non en ordre = effectif, seuils emboites' "pm.expect(j.parClasse.every(function (c) { return c.enOrdre.nombre + c.nonEnOrdre.nombre === c.effectif && c.auMoinsHaut.nombre <= c.auMoinsMoyen.nombre && c.auMoinsMoyen.nombre <= c.auMoinsBas.nombre && c.auMoinsBas.nombre <= c.effectif; })).to.eql(true);")
    )
$lot += Req 'C. Statistiques' '56 - Une seule classe' GET '/api/v1/jury/statistiques?anneeId={{anneeId}}&classeCode=L1' `
    -Tests @( (T-Statut 200), (T-Verif 'Une classe, au moins nos 4 etudiants' "pm.expect(j.parClasse.length).to.eql(1); pm.expect(j.parClasse[0].classe).to.eql('L1'); pm.expect(j.parClasse[0].effectif).to.be.at.least(4); pm.expect(j.filtre.classe).to.eql('L1');") )

# ---------- D. LA SITUATION A UNE DATE ----------
$lot += Req 'D. Situation a une date' '57 - La veille : personne navait encore paye' GET ($liste + '&dateReference={{hier}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Les paiements daujourdhui sont ignores' "pm.expect(j.dateReference).to.eql(pm.environment.get('hier')); pm.expect(j.donnees.length).to.eql(4); pm.expect(j.donnees.every(function (d) { return d.totalPaye === '0.00' && d.tranche === 'AUCUN_PAIEMENT' && d.pourcentage === 0; })).to.eql(true); pm.expect(j.totaux.totalPaye).to.eql('0.00');")
    )
$lot += Req 'D. Situation a une date' '58 - A la fin daujourdhui : comme la situation actuelle' GET ($liste + '&dateReference={{aujourdhui}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Memes pourcentages que la reference' "var b = JSON.parse(pm.environment.get('baseline')); pm.expect(j.donnees.length).to.eql(4); pm.expect(j.donnees.every(function (d) { return b.filter(function (x) { return x.m === d.matricule; })[0].p === d.pourcentage; })).to.eql(true);")
    )

# ---------- E. DETTE ANCIENNE : TOUJOURS AVEC LANNEE ET LA CLASSE ----------
$lot += Req 'E. Dette ancienne' '59 - DM250902, en L2 : une dette de 350 USD de 2025-2026, en L1' GET '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=L2&q=DM250902' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un etudiant, rien paye cette annee' "pm.expect(j.pagination.total).to.eql(1); var d = j.donnees[0]; pm.expect(d.matricule).to.eql('DM250902'); pm.expect(d.totalPaye).to.eql('0.00'); pm.expect(d.tranche).to.eql('AUCUN_PAIEMENT');"),
        (T-Verif 'La dette ancienne indique son annee ET sa classe' "var a = j.donnees[0].detteAncienne; pm.expect(a).to.be.an('object'); pm.expect(a.details.length).to.eql(1); pm.expect(a.details[0].annee).to.eql('2025-2026'); pm.expect(a.details[0].classe).to.eql('L1'); pm.expect(a.details[0].resteUsd).to.eql('350.00'); pm.expect(a.resteUsd).to.eql('350.00'); pm.expect(a.equivalentUsd).to.eql('350.00');")
    )
$lot += Req 'E. Dette ancienne' '60 - Filtre dette ancienne = true : lui' GET '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=L2&q=DM250902&detteAncienne=true' -Tests @( (T-Statut 200), (T-Verif 'Un' "pm.expect(j.pagination.total).to.eql(1);") )
$lot += Req 'E. Dette ancienne' '61 - Filtre dette ancienne = false : personne' GET '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=L2&q=DM250902&detteAncienne=false' -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )

$lot += Req 'E. Dette ancienne' '62 - Lannee 2025-2026 (cloturee), classe L1 : les deux etudiants des dettes' GET '/api/v1/jury/liste?anneeId={{annee2025Id}}&classeCode=L1&q=DM2509' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Deux etudiants, pas de dette plus ancienne' "pm.expect(j.pagination.total).to.eql(2); pm.expect(j.anneeScolaire.libelle).to.eql('2025-2026'); pm.expect(j.donnees.every(function (d) { return d.detteAncienne === null; })).to.eql(true);"),
        (T-Verif 'DM250902 : 350 USD dus, rien paye, 0 %' "var d = j.donnees.filter(function (x) { return x.matricule === 'DM250902'; })[0]; pm.expect(d.totalDu).to.eql('350.00'); pm.expect(d.totalPaye).to.eql('0.00'); pm.expect(d.pourcentage).to.eql(0); pm.expect(d.tranche).to.eql('AUCUN_PAIEMENT');"),
        (T-Verif 'DM250901 (repris) : 300 USD dus, pas de frais dentree' "var d = j.donnees.filter(function (x) { return x.matricule === 'DM250901'; })[0]; pm.expect(d.totalDu).to.eql('300.00'); pm.expect(Number(d.totalPaye)).to.be.at.least(0);")
    )

# ---------- F. LA LISTE D'AFFICHAGE ----------
$lot += Req 'F. Liste daffichage' '63 - En ordre / non en ordre, sans aucun montant' GET '/api/v1/jury/affichage?anneeId={{anneeId}}&classeCode=L1' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Les effectifs retombent sur les listes' "pm.expect(j.effectifs.total).to.eql(j.enOrdre.length + j.nonEnOrdre.length); pm.expect(j.titre).to.include('L1'); pm.expect(j.seuilOrdre).to.eql(100);"),
        (T-Verif 'A, B et C ne sont pas en ordre' "var m = j.nonEnOrdre.map(function (x) { return x.matricule; }); [pm.environment.get('matriculeA'), pm.environment.get('matriculeB'), pm.environment.get('matriculeC')].forEach(function (x) { pm.expect(m).to.include(x); });"),
        (T-Verif 'Seulement matricule et nom : aucun montant' "var tous = j.enOrdre.concat(j.nonEnOrdre); pm.expect(tous.every(function (x) { return Object.keys(x).sort().join() === 'matricule,nom'; })).to.eql(true); var texte = JSON.stringify(j); pm.expect(texte).to.not.include('totalDu'); pm.expect(texte).to.not.include('totalPaye'); pm.expect(texte).to.not.include('reste');")
    )
$lot += Req 'F. Liste daffichage' '64 - Sans classe = 400' GET '/api/v1/jury/affichage?anneeId={{anneeId}}' -Tests @( (T-Statut 400) )

# ---------- G. LES SEUILS PARAMETRABLES ----------
$lot += Req 'G. Seuils' '65 - Les seuils (SGAC)' GET '/api/v1/jury/parametres' `
    -Tests @( (T-Statut 200), (T-Verif 'Par defaut' "pm.expect(j.seuils).to.eql({ bas: 50, moyen: 80, haut: 90, ordre: 100 }); pm.expect(j.parDefaut).to.eql({ bas: 50, moyen: 80, haut: 90, ordre: 100 });") )

$lot += Req 'G. Seuils' '66 - Le DG fixe 40 / 70 / 95 / 100' PUT '/api/v1/jury/parametres' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{ bas = 40; moyen = 70; haut = 95; ordre = 100 } `
    -Tests @( (T-Statut 200), (T-Verif 'Enregistres' "pm.expect(j.seuils).to.eql({ bas: 40, moyen: 70, haut: 95, ordre: 100 });") )

$lot += Req 'G. Seuils' '67 - Avec ces seuils, AU_MOINS_BAS veut dire 40 %' GET ($liste + '&statut=AU_MOINS_BAS') `
    -Avant (Restaurer 'sgac') `
    -Tests @(
        (T-Statut 200),
        (VerifFiltre 'Exactement ceux a 40 % et plus' 'x.p >= 40'),
        (T-Verif 'Seuils et libelle suivent' "pm.expect(j.seuils.bas).to.eql(40); pm.expect(j.filtre.libelleStatut).to.eql('Au moins 40 %');")
    )

$lot += Req 'G. Seuils' '68 - Seuils en desordre = 400' PUT '/api/v1/jury/parametres' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{ bas = 80; moyen = 50; haut = 90; ordre = 100 } -Tests @( (T-Statut 400), (T-Verif 'Message : croissants' "pm.expect(JSON.stringify(j.message)).to.include('croissants');") )

$lot += Req 'G. Seuils' '69 - Le SGAC ne peut PAS modifier les seuils = 403' PUT '/api/v1/jury/parametres' `
    -Avant (Restaurer 'sgac') -Corps $defauts -Tests @( (T-Statut 403) )

$lot += Connexion 'G. Seuils' 'demob' 'sgac.demob' '70'

$lot += Req 'G. Seuils' '71 - DEMO-B garde ses propres seuils (par defaut)' GET '/api/v1/jury/parametres' `
    -Tests @( (T-Statut 200), (T-Verif 'Par defaut, pas 40' "pm.expect(j.seuils).to.eql({ bas: 50, moyen: 80, haut: 90, ordre: 100 });") )

$lot += Req 'G. Seuils' '72 - DEMO-B ne voit pas une annee de DEMO-LOCAL = 404' GET '/api/v1/jury/liste?anneeId={{anneeId}}&classeCode=L1' -Tests @( (T-Statut 404) )

$lot += Req 'G. Seuils' '73 - Retour aux seuils par defaut' PUT '/api/v1/jury/parametres' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps $defauts -Tests @( (T-Statut 200), (T-Verif 'Par defaut' "pm.expect(j.seuils).to.eql({ bas: 50, moyen: 80, haut: 90, ordre: 100 });") )

$lot += Req 'G. Seuils' '74 - Verification' GET '/api/v1/jury/parametres' `
    -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), (T-Verif 'Par defaut' "pm.expect(j.seuils.bas).to.eql(50);") )

# ---------- H. ROLES ----------
$lot += Req 'H. Roles' '75 - Le Budget ne voit PAS la liste = 403' GET ($liste) -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'H. Roles' '76 - Le Budget ne voit PAS les statistiques = 403' GET '/api/v1/jury/statistiques?anneeId={{anneeId}}' -Tests @( (T-Statut 403) )
$lot += Req 'H. Roles' '77 - Le Budget ne voit PAS la liste daffichage = 403' GET '/api/v1/jury/affichage?anneeId={{anneeId}}&classeCode=L1' -Tests @( (T-Statut 403) )
$lot += Req 'H. Roles' '78 - Le Budget ne voit PAS les seuils = 403' GET '/api/v1/jury/parametres' -Tests @( (T-Statut 403) )
$lot += Req 'H. Roles' '79 - SANS jeton = 401' GET '/api/v1/jury/liste?anneeId=1&classeCode=L1' -SansAuth -Tests @( (T-Statut 401) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B7b-1 (aide aux jurys : listes, seuils, statistiques, dette ancienne)' -Requetes $lot -Sortie 'postman/B7b1-Jury.postman_collection.json'