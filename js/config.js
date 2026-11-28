// Configuration globale du jeu.
// Des paramètres d'URL permettent de tester plus vite :
//   ?solo=1        -> autorise le démarrage à 1 joueur
//   ?loot=15       -> durée (s) de la phase de ramassage
//   ?peerHost=...  -> serveur de signalisation PeerJS personnalisé (&peerPort=9000)
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');

export const CFG = {
  TITLE: 'ÎLE ROYALE',
  TILE: 16,
  MAP: 208,
  OPEN_TIME: 3,                                  // secondes à maintenir pour ouvrir une caisse
  MAX_PLAYERS: 8,
  MIN_PLAYERS: q.get('solo') ? 1 : 2,
  LOOT_TIME: Math.max(5, +q.get('loot') || 60), // secondes sur l'île privée
  TP_TIME: 3,                                    // compte à rebours de téléportation
  TICK: 30,                                      // simulation (Hz)
  SNAP_EVERY: 2,                                 // un snapshot toutes les N ticks (15 Hz)
  SPEED: 70,                                     // px/s
  PL_R: 4,                                       // demi-hitbox joueur
  MAXHP: 100,
  VIEW_R: 300,                                   // rayon d'intérêt réseau (px)
  PEER_PREFIX: 'ileroyale-v1-',
  CODE_CHARS: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  CODE_LEN: 5,
  DEBUG: !!q.get('debug'),
};

export const PLAYER_COLORS = [
  '#e74c3c', '#3498db', '#2ecc71', '#f1c40f',
  '#9b59b6', '#e67e22', '#fd79a8', '#1abc9c',
];

export const URL_JOIN = q.get('join') ? q.get('join').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) : '';

// Ajoute ici ton propre relais TURN (ex. compte gratuit sur metered.ca ou Cloudflare) pour que des joueurs
// sur des réseaux différents (4G/5G, Wi-Fi invité…) puissent toujours se connecter. Exemple :
//   { urls: 'turn:global.relay.metered.ca:443', username: '...', credential: '...' }
export const TURN_SERVERS = [];

// Relais de secours (brokers MQTT publics en WebSocket sécurisé). Utilisé automatiquement si le P2P échoue.
// ?relay=ws://127.0.0.1:1884 pour tester ; ?nop2p=1 force le relais.
export const RELAY_URLS = q.get('relay') ? [q.get('relay')] : [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
export const NO_P2P = !!q.get('nop2p');

// Serveur de signalisation : par défaut le cloud public gratuit de PeerJS.
// (Il ne sert qu'à mettre les joueurs en relation : ensuite tout passe en direct, en WebRTC.)
export const PEER_OPTS = (() => {
  const o = {
    debug: 0,
    config: {
      iceServers: [
        ...TURN_SERVERS,
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:global.stun.twilio.com:3478' },
        // Relais TURN public « best effort » : aide quand un réseau 4G/5G bloque le P2P direct.
        // Pour un usage sérieux, remplace par ton propre serveur TURN.
        { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' },
      ],
    },
  };
  if (q.get('peerHost')) {
    o.host = q.get('peerHost');
    o.port = +q.get('peerPort') || 9000;
    o.path = '/';
    o.secure = q.get('peerSecure') === '1';
    o.config = { iceServers: [] };
  }
  return o;
})();
