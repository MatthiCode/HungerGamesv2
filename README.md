# 🏝️ Île Royale

Jeu de survie **pixel 2D vu du dessus**, multijoueur (2 à 8 joueurs), jouable dans **Safari sur iPhone / iPad** (et sur ordinateur). 100 % statique : hébergé sur **GitHub Pages**, aucun serveur de jeu à gérer.

## Comment jouer
1. Une personne clique sur **Créer une partie** et partage le **code à 5 caractères** (ou le lien via le bouton *Partager*).
2. Les autres saisissent le code et cliquent sur **Rejoindre**. Il faut **2 joueurs minimum**, 8 maximum.
3. **Phase 1 (1 min)** – chaque joueur est seul sur sa petite île : il touche les caisses pour s'équiper (épée, lance, arc, armure, masque à gaz, soins, répulsif à araignées…).
4. **Téléportation** – tout le monde arrive sur la même grande île.
5. **Phase 2** – combattre… ou se cacher dans les **hautes herbes** (invisible de loin, tant qu'on n'attaque pas). Événements aléatoires :
   - ☣️ **fumée toxique** (le masque à gaz protège),
   - 🕷️ **araignées** qui sortent de terre (le répulsif les éloigne),
   - ⚡ **orage** (évite les cercles rouges),
   - 📦 **ravitaillement** parachuté (repère-le sur la mini-carte),
   - 🌊 **marée montante** : la zone sûre rétrécit.
6. Le **dernier survivant** gagne. Les éliminés laissent un sac de butin et peuvent observer la partie.

### Contrôles
| | Tactile (iPhone/iPad) | Clavier |
|---|---|---|
| Déplacement | joystick flottant (moitié gauche de l'écran) | ZQSD / WASD / flèches |
| Attaque | gros bouton rond | Espace |
| Ouvrir une caisse | **maintenir** le bouton jaune « OUVRIR » 3 s (tu es immobile) | F (maintenu) |
| Soin / Répulsif / Changer d'arme | boutons ronds | E / R / X |

Avec l'**arc**, un tracé pointillé montre où partira la flèche (il devient rouge et se verrouille sur une cible à portée).

## Déploiement sur GitHub Pages
1. Fusionne la branche sur `main` (ou choisis la branche de ton choix).
2. Dépôt → **Settings → Pages → Build and deployment → Source : Deploy from a branch**, branche `main`, dossier `/ (root)`.
3. Le jeu est en ligne sur `https://<utilisateur>.github.io/<dépôt>/`. Sur iPhone/iPad : *Partager → Sur l'écran d'accueil* pour jouer en plein écran.

## Comment ça marche (réseau)
- Connexion **pair-à-pair WebRTC** via [PeerJS](https://peerjs.com) (version embarquée dans `vendor/`). Le *code de partie* est l'identifiant PeerJS de l'hôte.
- Le serveur de mise en relation utilisé est le **cloud public gratuit de PeerJS** ; il ne sert qu'à la poignée de main initiale.
- L'**hôte** (le créateur) exécute la simulation du jeu (`js/sim.js`) ; les autres envoient leurs commandes et reçoivent l'état à 15 Hz. **Le créateur doit garder l'app ouverte et l'écran allumé** pendant la partie.
- **Relais automatique** : si la liaison directe est impossible (4G/5G, pare-feu, Wi-Fi invité…), le jeu bascule seul sur un relais public MQTT en WebSocket (`js/relay.js`, brokers publics listés dans `js/config.js`). Aucune action requise. Les messages de jeu (pseudos, positions) transitent alors par ce broker public.
- Certains réseaux 4G/5G ou Wi-Fi d'entreprise bloquent le P2P direct : un relais TURN public « best effort » est configuré dans `js/config.js`. Pour un usage fiable, mets ton propre serveur TURN et/ou ton propre serveur PeerJS (`?peerHost=mon.serveur&peerPort=443&peerSecure=1`).

## Développement local
```bash
python3 -m http.server 8080       # puis http://localhost:8080
```
Paramètres d'URL utiles : `?solo=1` (démarrer seul), `?loot=10` (phase 1 raccourcie), `?debug=1`.
Pour tester sans internet : `npm i peer` puis un `PeerServer({port: 9000})` local et `?peerHost=127.0.0.1&peerPort=9000`.

## Structure
```
index.html, css/style.css
js/main.js    écrans, création/jonction, boucle de rendu
js/net.js     PeerJS (création / jonction de partie)
js/host.js    salon + boucle de simulation + diffusion (côté hôte)
js/sim.js     règles du jeu (combat, loot, araignées, fumée, orage, marée…)
js/client.js  état local, prédiction de mouvement, interpolation
js/world.js   génération déterministe des îles
js/render.js  sprites pixel générés par code + rendu
js/input.js, ui.js, audio.js
vendor/       PeerJS (MIT)
```
