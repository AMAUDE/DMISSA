# Plateforme DMISSA – plans de lotissement par localité

Lancer : double-cliquer `demarrer.bat` (ou `node server.js`), puis ouvrir http://localhost:3000.
Les collègues du même réseau y accèdent via http://<IP-de-ce-poste>:3000 (commentaires partagés, base `collab.db`).

Fenêtres : Vue d'ensemble (recherche, type, n° d'arrêté) · Direction (DU / DTC / non renseigné) · Chevauchement (zones, lots en conflit au zoom).
Aucune superficie n'est exposée.

## Localités
Chaque localité a son dossier `data/<id>/` avec les trois mêmes fichiers : `lots.geojson`, `zones.geojson`
(zones de chevauchement produites par le cartographe dans QGIS) et `plans.json`.
La liste des localités est dans `data/localites.json` ; `defaut` indique celle qui s'ouvre en premier (Bingerville).
Un menu en haut de la carte permet de changer de localité (il n'apparaît qu'à partir de deux localités).
Lien direct vers une localité : `https://amaude.github.io/DMISSA/?loc=<id>`.

Ajouter une localité (en attendant l'Espace cartographe) :
1. Exporter ses trois fichiers dans `data/<id>/` (`<id>` en minuscules, sans espace ni accent, ex. `cocody`).
2. Ajouter une entrée dans `data/localites.json` : `{ "id": "cocody", "nom": "Cocody", "dossier": "cocody" }`.
3. Lancer `node build-pages.js` puis publier.

Bingerville (`data/bingerville/`) est exportée depuis QGIS par `export_data.py` : `lots.geojson` (couche Bingerville_plans_liste_excel),
`zones.geojson` (chevauchement_bon), `plans.json` (un enregistrement par plan + emprise utilisée pour le zoom).
Les commentaires de Bingerville gardent leurs anciennes références (`commentaires_sans_prefixe`) ; ceux des autres localités sont préfixés par leur id.

## Mise en ligne (GitHub Pages)
`node build-pages.js` génère le dossier `docs/` (site statique). Dans GitHub : Settings → Pages → Source « Deploy from a branch » → branche `main`, dossier `/docs`.
Adresse du site : https://amaude.github.io/DMISSA/
Sans serveur, les commentaires sont enregistrés localement dans le navigateur ; pour des commentaires partagés, lancer `node server.js`.
