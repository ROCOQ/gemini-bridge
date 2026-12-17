# gemini-bridge — Gemini et Nano Banana dans Claude

Serveur MCP qui donne à Claude trois outils Google :

| Outil | Ce qu'il fait |
|---|---|
| `gemini_ask` | Pose une question à Gemini (Pro ou Flash), avec fichiers joints (images, PDF, audio, vidéo) et, en option, recherche Google avec sources. |
| `gemini_image` | Crée ou modifie des images avec **Nano Banana** (`quality: "fast"`) ou **Nano Banana Pro** (`quality: "pro"`) : format, résolution 1K/2K/4K, jusqu'à 14 images de référence. |
| `gemini_models` | Liste les modèles disponibles pour ta clé (utile quand Google sort un nouveau modèle). |

Il marche dans les trois endroits :

| Où | Comment | Section |
|---|---|---|
| **Claude Desktop** (discussions + projets) | double-clic sur [`gemini-bridge.mcpb`](https://github.com/ROCOQ/gemini-bridge/releases/latest/download/gemini-bridge.mcpb) | [1](#1-claude-desktop-discussions-et-projets) |
| **Claude Code** | `./scripts/install-claude-code.sh` (serveur + skill + sous-agent) | [2](#2-claude-code) |
| **claude.ai web / mobile** (discussions + projets) | connecteur personnalisé hébergé (Cloud Run…) + skill | [3](#3-claudeai-web-et-mobile) |

## ⚠️ Abonnement Gemini vs clé API

Ton abonnement **Google AI Pro / Ultra** (l'app Gemini) **ne donne pas d'accès programmatique**
utilisable par un autre outil :

- Il n'existe pas d'API officielle derrière l'app Gemini, et Nano Banana n'est accessible aux
  programmes que par l'**API Gemini** (clé AI Studio) ou Vertex AI.
- Le seul chemin « abonnement » était la connexion Google de Gemini CLI. D'après la doc Google,
  Gemini CLI a été remplacé par l'**Antigravity CLI** pour les comptes Google One le 18 juin 2026,
  et un représentant Google a répondu sur le forum officiel que faire piloter `agy -p` par un
  agent tiers comme Claude Code **n'est pas autorisé sur les forfaits grand public**, en
  recommandant une clé API à la place.

Ce projet utilise donc la **clé API Gemini**, la voie officielle. Elle se crée en 1 minute avec
le même compte Google : <https://aistudio.google.com/apikey>. Elle a un niveau gratuit (avec
quotas) ; selon le modèle (surtout les modèles d'image) Google peut demander d'activer la
facturation sur le projet. Vérifie les tarifs à jour sur <https://ai.google.dev/pricing>.

---

## 1. Claude Desktop (discussions et projets)

1. Installe [Node.js 20+](https://nodejs.org) si ce n'est pas déjà fait.
2. Télécharge [`gemini-bridge.mcpb`](https://github.com/ROCOQ/gemini-bridge/releases/latest/download/gemini-bridge.mcpb)
   (ou construis-le : `./scripts/build.sh` dans le dépôt cloné).
3. Double-clique dessus (ou Claude Desktop → **Réglages → Extensions → Installer une extension**).
4. Colle ta clé API Gemini, choisis le dossier où enregistrer les images, active l'extension.

Les outils sont alors disponibles dans toutes les discussions **et** dans les projets de Claude Desktop.
Les images sont enregistrées en pleine résolution dans le dossier choisi
(par défaut `~/Pictures/gemini-bridge`) et un aperçu s'affiche dans la conversation.

## 2. Claude Code

```bash
git clone https://github.com/ROCOQ/gemini-bridge.git
```

```bash
cd gemini-bridge && ./scripts/install-claude-code.sh
```

Le script demande la clé, puis :
- enregistre le serveur MCP `gemini` pour tous tes projets (`claude mcp add -s user`) ;
- installe le **skill** `gemini` (`~/.claude/skills/gemini/`) : Claude sait quand et comment
  utiliser Gemini et Nano Banana ;
- installe le **sous-agent** `gemini` (`~/.claude/agents/gemini.md`) : Claude peut lui déléguer
  une tâche (« demande à l'agent gemini un second avis sur ce module »).

Sous Windows (PowerShell), l'équivalent manuel :

```powershell
npm install --omit=dev; claude mcp add gemini -s user -e GEMINI_API_KEY=TA_CLE -- node "$PWD\src\index.js"
```

puis copie `claude\skills\gemini` dans `%USERPROFILE%\.claude\skills\` et
`claude\agents\gemini.md` dans `%USERPROFILE%\.claude\agents\`.

Vérifier : `claude mcp list` doit afficher `gemini: … ✓ Connected`.

## 3. claude.ai (web et mobile)

claude.ai ne peut pas lancer un programme sur ton ordinateur : il faut héberger le serveur
sur Internet et l'ajouter comme **connecteur personnalisé**.

### a) Déployer (exemple : Google Cloud Run, tu as déjà le compte Google)

```bash
export MCP_SECRET=$(openssl rand -hex 24); echo "Garde ce secret : $MCP_SECRET"
```

```bash
gcloud run deploy gemini-bridge --source . --region europe-west1 --allow-unauthenticated --set-env-vars "MCP_SECRET=$MCP_SECRET,GEMINI_API_KEY=TA_CLE"
```

(Toute plateforme qui accepte un `Dockerfile` convient : Render, Railway, Fly.io…
Pour mieux protéger la clé sur Cloud Run, utilise `--set-secrets` avec Secret Manager.)

L'adresse du connecteur est : `https://<ton-service>.run.app/mcp/<MCP_SECRET>`.
Le secret dans l'URL sert de mot de passe : ne la partage pas. Si elle fuit, redéploie
avec un nouveau `MCP_SECRET`.

### b) Ajouter le connecteur

claude.ai → **Réglages → Connecteurs → Ajouter un connecteur personnalisé** → colle l'URL ci-dessus.
Active-le ensuite dans une discussion ou un projet via le menu des outils (« + » / curseur des outils).

### c) Ajouter le skill (optionnel mais conseillé)

claude.ai → **Réglages → Capacités → Skills → Importer** →
[`gemini-skill.zip`](https://github.com/ROCOQ/gemini-bridge/releases/latest/download/gemini-skill.zip).

En mode distant, le serveur ne lit pas tes fichiers locaux : pour modifier une image,
joins-la à la discussion, et Claude la passe à l'outil (URL `https://` ou `data:`).
Les images générées s'affichent dans la conversation (aperçu JPEG ≤ 1024 px).

### Dans un projet

Ajoute par exemple aux instructions du projet :
> Pour toute image (création, retouche, visuel), utilise l'outil `gemini_image` (Nano Banana).
> Pour un second avis ou une info récente, utilise `gemini_ask`.

---

## Exemples de demandes

- « Avec Nano Banana, crée une affiche 3:4 pour un concert de jazz, style années 60, texte "Blue Night — 12 mars". » (→ `quality: pro` grâce au texte)
- « Retouche `~/Desktop/photo.jpg` : remplace le fond par une plage au coucher du soleil, garde le visage identique. »
- « Demande à Gemini Pro un second avis sur ce plan d'architecture. »
- « Résume cette vidéo `~/Downloads/conf.mp4` avec Gemini. »
- « Quelles sont les dernières annonces de Google sur Gemini ? Utilise la recherche Google. »

## Configuration (variables d'environnement)

| Variable | Défaut | Rôle |
|---|---|---|
| `GEMINI_API_KEY` | — (obligatoire) | Clé API Gemini (`GOOGLE_API_KEY` accepté aussi). |
| `GEMINI_TEXT_MODEL` | `gemini-pro-latest` | Modèle de `gemini_ask` avec `model: "pro"`. |
| `GEMINI_FAST_MODEL` | `gemini-flash-latest` | Modèle avec `model: "flash"`. |
| `GEMINI_IMAGE_MODEL` | `gemini-3.1-flash-image` | Nano Banana 2 (`quality: "fast"`). |
| `GEMINI_PRO_IMAGE_MODEL` | `gemini-3-pro-image` | Nano Banana Pro (`quality: "pro"`). |
| `GEMINI_OUTPUT_DIR` | `~/Pictures/gemini-bridge` | Dossier des images (mode local). |
| `GEMINI_SAVE_IMAGES` | `true` | `false` pour ne pas écrire sur le disque. |
| `GEMINI_PREVIEW_MAX_PX` | `1024` | Taille max de l'aperçu renvoyé à Claude. |
| `MCP_SECRET` | — | Mode distant : secret de l'URL (≥ 24 caractères, obligatoire). |
| `PORT` | `8787` (8080 en Docker) | Mode distant : port HTTP. |

Si Google sort un nouveau modèle, demande « liste les modèles Gemini d'image » à Claude
(outil `gemini_models`) puis change la variable, ou précise simplement le modèle dans ta demande.

## Développement

```bash
npm install && npm test
```

Le test lance le serveur (stdio et HTTP) contre une fausse API Gemini locale.
`./scripts/build.sh` produit `dist/gemini-bridge.mcpb` et `dist/gemini-skill.zip`.

## Confidentialité

Tout ce que Claude envoie à ces outils (texte, fichiers, images) part chez Google via ton
compte API, sous les conditions de l'API Gemini. Sur le niveau gratuit, Google peut utiliser
ces données pour améliorer ses produits ; avec la facturation activée, non. N'y envoie pas
de données sensibles.
