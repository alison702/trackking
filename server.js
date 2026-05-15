const express = require('express');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');
const useragent = require('express-useragent');
const path = require('path');
const session = require('express-session');

const app = express();
const PORT = process.env.PORT || 3000;

// Credenciais de acesso
const ADMIN_USER = process.env.ADMIN_USER || 'king';
const ADMIN_PASS = process.env.ADMIN_PASS || '@Godgg011';

// Banco de dados
const db = new Database('tracker.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS links (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    destination TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_id TEXT NOT NULL,
    ip TEXT,
    country TEXT,
    city TEXT,
    device TEXT,
    os TEXT,
    browser TEXT,
    is_unique INTEGER DEFAULT 1,
    clicked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (link_id) REFERENCES links(id)
  );
`);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(useragent.express());
app.use(session({
  secret: 'tracker_secret_key_2024',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Middleware de autenticação
function requireAuth(req, res, next) {
  if (req.session && req.session.loggedIn) return next();
  res.redirect('/login');
}

// Página de login
app.get('/login', (req, res) => {
  if (req.session && req.session.loggedIn) return res.redirect('/');
  res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Login — Painel de Rastreamento</title>
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0f0f0f; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
.box { background: #1a1a1a; border: 1px solid #2a2a2a; border-radius: 12px; padding: 2rem; width: 100%; max-width: 360px; }
h1 { font-size: 20px; font-weight: 600; color: #fff; margin-bottom: 0.25rem; }
p { font-size: 13px; color: #888; margin-bottom: 1.5rem; }
label { font-size: 12px; color: #aaa; display: block; margin-bottom: 4px; }
input { width: 100%; background: #111; border: 1px solid #333; border-radius: 8px; padding: 10px 12px; color: #fff; font-size: 14px; margin-bottom: 1rem; outline: none; }
input:focus { border-color: #7c3aed; }
button { width: 100%; background: #7c3aed; color: #fff; border: none; border-radius: 8px; padding: 11px; font-size: 14px; font-weight: 600; cursor: pointer; }
button:hover { background: #6d28d9; }
.err { color: #f87171; font-size: 13px; margin-bottom: 1rem; }
</style>
</head>
<body>
<div class="box">
  <h1>🔒 Painel de Rastreamento</h1>
  <p>Faça login para acessar</p>
  ${req.query.erro ? '<p class="err">Usuário ou senha incorretos.</p>' : ''}
  <form method="POST" action="/login">
    <label>Usuário</label>
    <input type="text" name="usuario" required autofocus>
    <label>Senha</label>
    <input type="password" name="senha" required>
    <button type="submit">Entrar</button>
  </form>
</div>
</body>
</html>`);
});

app.post('/login', (req, res) => {
  const { usuario, senha } = req.body;
  if (usuario === ADMIN_USER && senha === ADMIN_PASS) {
    req.session.loggedIn = true;
    res.redirect('/');
  } else {
    res.redirect('/login?erro=1');
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/login');
});

// Painel principal
app.get('/', requireAuth, (req, res) => {
  res.send(getPainelHTML());
});

// API — listar links
app.get('/api/links', requireAuth, (req, res) => {
  const links = db.prepare(`
    SELECT l.*, 
      COUNT(c.id) as total_clicks,
      SUM(c.is_unique) as unique_clicks
    FROM links l
    LEFT JOIN clicks c ON c.link_id = l.id
    GROUP BY l.id
    ORDER BY l.created_at DESC
  `).all();
  res.json(links);
});

// API — criar link
app.post('/api/links', requireAuth, (req, res) => {
  const { name, destination } = req.body;
  if (!name || !destination) return res.status(400).json({ error: 'Nome e destino são obrigatórios' });
  const id = uuidv4().split('-')[0];
  db.prepare('INSERT INTO links (id, name, destination) VALUES (?, ?, ?)').run(id, name, destination);
  res.json({ id, name, destination });
});

// API — deletar link
app.delete('/api/links/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM clicks WHERE link_id = ?').run(req.params.id);
  db.prepare('DELETE FROM links WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// API — cliques de um link
app.get('/api/links/:id/clicks', requireAuth, (req, res) => {
  const clicks = db.prepare('SELECT * FROM clicks WHERE link_id = ? ORDER BY clicked_at DESC LIMIT 200').all(req.params.id);
  res.json(clicks);
});

// API — stats de um link
app.get('/api/links/:id/stats', requireAuth, (req, res) => {
  const id = req.params.id;
  const total = db.prepare('SELECT COUNT(*) as n FROM clicks WHERE link_id = ?').get(id).n;
  const unique = db.prepare('SELECT SUM(is_unique) as n FROM clicks WHERE link_id = ?').get(id).n || 0;
  const devices = db.prepare('SELECT device, COUNT(*) as n FROM clicks WHERE link_id = ? GROUP BY device').all(id);
  const browsers = db.prepare('SELECT browser, COUNT(*) as n FROM clicks WHERE link_id = ? GROUP BY browser').all(id);
  const oses = db.prepare('SELECT os, COUNT(*) as n FROM clicks WHERE link_id = ? GROUP BY os').all(id);
  const countries = db.prepare('SELECT country, COUNT(*) as n FROM clicks WHERE link_id = ? GROUP BY country ORDER BY n DESC LIMIT 10').all(id);
  const byHour = db.prepare(`SELECT strftime('%H:00', clicked_at) as hora, COUNT(*) as n FROM clicks WHERE link_id = ? GROUP BY hora ORDER BY hora`).all(id);
  const recent = db.prepare('SELECT * FROM clicks WHERE link_id = ? ORDER BY clicked_at DESC LIMIT 10').all(id);
  res.json({ total, unique, devices, browsers, oses, countries, byHour, recent });
});

// API — stats globais
app.get('/api/stats', requireAuth, (req, res) => {
  const totalLinks = db.prepare('SELECT COUNT(*) as n FROM links').get().n;
  const totalClicks = db.prepare('SELECT COUNT(*) as n FROM clicks').get().n;
  const uniqueClicks = db.prepare('SELECT SUM(is_unique) as n FROM clicks').get().n || 0;
  const hoje = db.prepare(`SELECT COUNT(*) as n FROM clicks WHERE date(clicked_at) = date('now')`).get().n;
  const aoVivo = db.prepare(`SELECT COUNT(*) as n FROM clicks WHERE clicked_at >= datetime('now', '-5 minutes')`).get().n;
  res.json({ totalLinks, totalClicks, uniqueClicks, hoje, aoVivo });
});

// Rota de redirecionamento — registra o clique
app.get('/r/:id', async (req, res) => {
  const link = db.prepare('SELECT * FROM links WHERE id = ?').get(req.params.id);
  if (!link) return res.status(404).send('Link não encontrado');

  const ua = req.useragent;
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  const device = ua.isMobile ? 'Celular' : ua.isTablet ? 'Tablet' : 'Computador';
  const os = ua.os || 'Desconhecido';
  const browser = ua.browser || 'Desconhecido';

  // Verificar se é único (mesmo IP no mesmo link nas últimas 24h)
  const existing = db.prepare(`SELECT id FROM clicks WHERE link_id = ? AND ip = ? AND clicked_at >= datetime('now', '-24 hours')`).get(link.id, ip);
  const is_unique = existing ? 0 : 1;

  // Buscar país/cidade via API gratuita
  let country = 'Desconhecido';
  let city = 'Desconhecido';
  try {
    const geoRes = await fetch(`http://ip-api.com/json/${ip}?lang=pt-BR&fields=country,city,status`);
    const geo = await geoRes.json();
    if (geo.status === 'success') {
      country = geo.country || 'Desconhecido';
      city = geo.city || 'Desconhecido';
    }
  } catch (e) {}

  db.prepare('INSERT INTO clicks (link_id, ip, country, city, device, os, browser, is_unique) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(link.id, ip, country, city, device, os, browser, is_unique);

  res.redirect(link.destination);
});

function getPainelHTML() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Painel de Rastreamento</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0f0f0f;color:#e0e0e0;min-height:100vh}
.sidebar{position:fixed;left:0;top:0;bottom:0;width:220px;background:#141414;border-right:1px solid #222;padding:1.5rem 1rem;display:flex;flex-direction:column;gap:4px}
.logo{font-size:16px;font-weight:700;color:#fff;margin-bottom:1.5rem;padding:0 0.5rem}
.logo span{color:#7c3aed}
.nav-btn{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:8px;cursor:pointer;font-size:13px;color:#aaa;border:none;background:none;width:100%;text-align:left;transition:all 0.15s}
.nav-btn:hover,.nav-btn.active{background:#1e1e1e;color:#fff}
.nav-btn .icon{font-size:16px}
.logout{margin-top:auto;color:#f87171}
.main{margin-left:220px;padding:2rem}
.topbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:2rem}
.topbar h1{font-size:20px;font-weight:600}
.live-badge{background:#064e3b;color:#34d399;font-size:11px;padding:4px 10px;border-radius:20px;font-weight:600;display:flex;align-items:center;gap:5px}
.live-dot{width:6px;height:6px;background:#34d399;border-radius:50%;animation:pulse 1.5s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.3}}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:2rem}
.card{background:#1a1a1a;border:1px solid #222;border-radius:12px;padding:1.25rem}
.card .lbl{font-size:11px;color:#666;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.5px}
.card .val{font-size:26px;font-weight:700;color:#fff}
.card .sub{font-size:11px;color:#555;margin-top:3px}
.card.green .val{color:#34d399}
.card.purple .val{color:#a78bfa}
.section{background:#1a1a1a;border:1px solid #222;border-radius:12px;padding:1.5rem;margin-bottom:1.5rem}
.section h2{font-size:14px;font-weight:600;color:#fff;margin-bottom:1rem}
.btn{padding:9px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;border:none;transition:all 0.15s}
.btn-primary{background:#7c3aed;color:#fff}
.btn-primary:hover{background:#6d28d9}
.btn-danger{background:#7f1d1d;color:#f87171;font-size:12px;padding:6px 10px}
.btn-danger:hover{background:#991b1b}
.btn-outline{background:transparent;border:1px solid #333;color:#aaa;font-size:12px;padding:6px 12px}
.btn-outline:hover{border-color:#7c3aed;color:#a78bfa}
input,select{background:#111;border:1px solid #333;border-radius:8px;padding:9px 12px;color:#fff;font-size:13px;outline:none;width:100%}
input:focus,select:focus{border-color:#7c3aed}
.form-row{display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end}
.form-group label{font-size:12px;color:#888;display:block;margin-bottom:5px}
.links-table{width:100%;border-collapse:collapse}
.links-table th{font-size:11px;color:#555;text-align:left;padding:8px 12px;border-bottom:1px solid #222;text-transform:uppercase}
.links-table td{padding:12px 12px;border-bottom:1px solid #1e1e1e;font-size:13px;vertical-align:middle}
.links-table tr:hover td{background:#1e1e1e}
.link-url{color:#a78bfa;font-family:monospace;font-size:12px;cursor:pointer}
.link-url:hover{color:#7c3aed}
.badge-device{font-size:11px;padding:3px 8px;border-radius:20px;background:#1e1b4b;color:#a78bfa}
.clicks-list{display:flex;flex-direction:column;gap:8px}
.click-item{background:#111;border:1px solid #1e1e1e;border-radius:8px;padding:10px 14px;display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center}
.click-time{font-size:11px;color:#555;white-space:nowrap}
.click-info{font-size:12px;color:#aaa}
.click-info strong{color:#e0e0e0}
.modal-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:100;align-items:center;justify-content:center}
.modal-overlay.open{display:flex}
.modal{background:#1a1a1a;border:1px solid #333;border-radius:16px;padding:2rem;width:90%;max-width:800px;max-height:85vh;overflow-y:auto}
.modal h2{font-size:16px;font-weight:600;margin-bottom:1.5rem;display:flex;justify-content:space-between;align-items:center}
.modal-close{cursor:pointer;color:#666;font-size:20px;line-height:1}
.modal-close:hover{color:#fff}
.stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:1.5rem}
.stat-box{background:#111;border-radius:8px;padding:12px;text-align:center}
.stat-box .n{font-size:20px;font-weight:700;color:#a78bfa}
.stat-box .l{font-size:11px;color:#555;margin-top:3px}
.bar-row{display:flex;align-items:center;gap:10px;margin-bottom:6px}
.bar-label{font-size:12px;color:#aaa;width:100px;flex-shrink:0;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.bar-track{flex:1;background:#222;border-radius:4px;height:6px}
.bar-fill{background:#7c3aed;border-radius:4px;height:6px;transition:width 0.5s}
.bar-num{font-size:11px;color:#666;width:30px;text-align:right;flex-shrink:0}
.tab-row{display:flex;gap:4px;margin-bottom:1rem}
.tab{padding:6px 14px;border-radius:6px;font-size:12px;cursor:pointer;border:1px solid #333;background:none;color:#666}
.tab.active{background:#7c3aed;color:#fff;border-color:#7c3aed}
.empty{text-align:center;padding:3rem;color:#555;font-size:13px}
.copy-toast{position:fixed;bottom:2rem;right:2rem;background:#7c3aed;color:#fff;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:600;z-index:999;display:none}
@media(max-width:768px){.sidebar{display:none}.main{margin-left:0}.form-row{grid-template-columns:1fr}}
</style>
</head>
<body>

<div class="sidebar">
  <div class="logo">🔗 <span>Track</span>King</div>
  <button class="nav-btn active" onclick="showPage('dashboard')">
    <span class="icon">📊</span> Dashboard
  </button>
  <button class="nav-btn" onclick="showPage('links')">
    <span class="icon">🔗</span> Meus Links
  </button>
  <button class="nav-btn" onclick="showPage('clicks')">
    <span class="icon">👁️</span> Cliques ao Vivo
  </button>
  <button class="nav-btn logout" onclick="location.href='/logout'">
    <span class="icon">🚪</span> Sair
  </button>
</div>

<div class="main">
  <div id="page-dashboard">
    <div class="topbar">
      <h1>Dashboard</h1>
      <div class="live-badge"><div class="live-dot"></div> AO VIVO</div>
    </div>
    <div class="cards" id="global-cards">
      <div class="card"><div class="lbl">Total de Links</div><div class="val" id="g-links">—</div></div>
      <div class="card purple"><div class="lbl">Total de Cliques</div><div class="val" id="g-total">—</div></div>
      <div class="card"><div class="lbl">Cliques Únicos</div><div class="val" id="g-unique">—</div></div>
      <div class="card"><div class="lbl">Cliques Hoje</div><div class="val" id="g-hoje">—</div></div>
      <div class="card green"><div class="lbl">Ao Vivo (5min)</div><div class="val" id="g-vivo">—</div><div class="sub">pessoas agora</div></div>
    </div>
    <div class="section">
      <h2>Links Recentes</h2>
      <div id="dashboard-links-list"></div>
    </div>
  </div>

  <div id="page-links" style="display:none">
    <div class="topbar">
      <h1>Meus Links</h1>
      <button class="btn btn-primary" onclick="document.getElementById('novo-link-form').scrollIntoView()">+ Novo Link</button>
    </div>
    <div class="section" id="novo-link-form">
      <h2>Criar Novo Link de Rastreamento</h2>
      <div class="form-row" style="margin-top:0.5rem">
        <div class="form-group">
          <label>Nome do link (ex: Ebook Campanha Instagram)</label>
          <input type="text" id="link-name" placeholder="Nome para identificar">
        </div>
        <div class="form-group">
          <label>URL de destino (sua página de vendas)</label>
          <input type="text" id="link-dest" placeholder="https://suapagina.com.br">
        </div>
        <button class="btn btn-primary" onclick="criarLink()">Criar</button>
      </div>
    </div>
    <div class="section">
      <h2>Todos os Links</h2>
      <table class="links-table">
        <thead><tr><th>Nome</th><th>Link de Rastreamento</th><th>Destino</th><th>Cliques</th><th>Únicos</th><th>Criado</th><th></th></tr></thead>
        <tbody id="links-tbody"></tbody>
      </table>
    </div>
  </div>

  <div id="page-clicks" style="display:none">
    <div class="topbar"><h1>Cliques ao Vivo</h1><div class="live-badge"><div class="live-dot"></div> Atualiza a cada 5s</div></div>
    <div class="section">
      <h2>Últimos 50 cliques em todos os links</h2>
      <div id="live-clicks-list"></div>
    </div>
  </div>
</div>

<!-- Modal de estatísticas -->
<div class="modal-overlay" id="modal-overlay" onclick="fecharModal(event)">
  <div class="modal" id="modal-content">
    <h2><span id="modal-title">Estatísticas</span><span class="modal-close" onclick="document.getElementById('modal-overlay').classList.remove('open')">✕</span></h2>
    <div id="modal-body"></div>
  </div>
</div>

<div class="copy-toast" id="copy-toast">✓ Link copiado!</div>

<script>
let currentPage = 'dashboard';
let liveInterval = null;
let host = window.location.origin;

function showPage(page) {
  ['dashboard','links','clicks'].forEach(p => {
    document.getElementById('page-'+p).style.display = p === page ? 'block' : 'none';
  });
  document.querySelectorAll('.nav-btn').forEach((b,i) => b.classList.remove('active'));
  document.querySelectorAll('.nav-btn')[['dashboard','links','clicks'].indexOf(page)].classList.add('active');
  currentPage = page;
  if (page === 'dashboard') { loadDashboard(); }
  if (page === 'links') { loadLinks(); }
  if (page === 'clicks') { loadLiveClicks(); }
}

async function loadDashboard() {
  const s = await fetch('/api/stats').then(r=>r.json());
  document.getElementById('g-links').textContent = s.totalLinks;
  document.getElementById('g-total').textContent = s.totalClicks;
  document.getElementById('g-unique').textContent = s.uniqueClicks;
  document.getElementById('g-hoje').textContent = s.hoje;
  document.getElementById('g-vivo').textContent = s.aoVivo;
  const links = await fetch('/api/links').then(r=>r.json());
  const el = document.getElementById('dashboard-links-list');
  if (!links.length) { el.innerHTML = '<div class="empty">Nenhum link criado ainda. Vá em Meus Links para criar o primeiro.</div>'; return; }
  el.innerHTML = '<table class="links-table"><thead><tr><th>Nome</th><th>Link</th><th>Cliques</th><th>Únicos</th></tr></thead><tbody>' +
    links.slice(0,5).map(l => \`<tr>
      <td>\${l.name}</td>
      <td><span class="link-url" onclick="copiarLink('\${host}/r/\${l.id}')">\${host}/r/\${l.id}</span></td>
      <td>\${l.total_clicks || 0}</td>
      <td>\${l.unique_clicks || 0}</td>
    </tr>\`).join('') + '</tbody></table>';
}

async function loadLinks() {
  const links = await fetch('/api/links').then(r=>r.json());
  const tbody = document.getElementById('links-tbody');
  if (!links.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty">Nenhum link ainda.</td></tr>'; return; }
  tbody.innerHTML = links.map(l => \`<tr>
    <td><strong>\${l.name}</strong></td>
    <td><span class="link-url" onclick="copiarLink('\${host}/r/\${l.id}')" title="Clique para copiar">\${host}/r/\${l.id} 📋</span></td>
    <td style="font-size:11px;color:#666;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">\${l.destination}</td>
    <td><strong style="color:#a78bfa">\${l.total_clicks || 0}</strong></td>
    <td>\${l.unique_clicks || 0}</td>
    <td style="font-size:11px;color:#555">\${new Date(l.created_at).toLocaleDateString('pt-BR')}</td>
    <td style="display:flex;gap:6px">
      <button class="btn btn-outline" onclick="verStats('\${l.id}', '\${l.name}')">Ver Stats</button>
      <button class="btn btn-danger" onclick="deletarLink('\${l.id}')">🗑</button>
    </td>
  </tr>\`).join('');
}

async function criarLink() {
  const name = document.getElementById('link-name').value.trim();
  const destination = document.getElementById('link-dest').value.trim();
  if (!name || !destination) { alert('Preencha o nome e a URL de destino'); return; }
  await fetch('/api/links', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({name, destination}) });
  document.getElementById('link-name').value = '';
  document.getElementById('link-dest').value = '';
  loadLinks();
}

async function deletarLink(id) {
  if (!confirm('Deletar este link e todos os cliques registrados?')) return;
  await fetch('/api/links/'+id, { method:'DELETE' });
  loadLinks();
}

async function verStats(id, name) {
  document.getElementById('modal-title').textContent = name;
  document.getElementById('modal-overlay').classList.add('open');
  document.getElementById('modal-body').innerHTML = '<div class="empty">Carregando...</div>';
  const s = await fetch('/api/links/'+id+'/stats').then(r=>r.json());
  
  function barras(items, total) {
    if (!items.length) return '<p style="color:#555;font-size:12px">Sem dados</p>';
    return items.map(i => \`<div class="bar-row">
      <div class="bar-label" title="\${i.device||i.browser||i.os||i.country}">\${i.device||i.browser||i.os||i.country||'?'}</div>
      <div class="bar-track"><div class="bar-fill" style="width:\${total ? Math.round((i.n/total)*100) : 0}%"></div></div>
      <div class="bar-num">\${i.n}</div>
    </div>\`).join('');
  }

  document.getElementById('modal-body').innerHTML = \`
    <div class="stat-grid">
      <div class="stat-box"><div class="n">\${s.total}</div><div class="l">Total Cliques</div></div>
      <div class="stat-box"><div class="n">\${s.unique}</div><div class="l">Únicos</div></div>
      <div class="stat-box"><div class="n">\${s.total - s.unique}</div><div class="l">Repetidos</div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-bottom:1.5rem">
      <div><h3 style="font-size:12px;color:#666;margin-bottom:10px;text-transform:uppercase">Dispositivos</h3>\${barras(s.devices, s.total)}</div>
      <div><h3 style="font-size:12px;color:#666;margin-bottom:10px;text-transform:uppercase">Navegadores</h3>\${barras(s.browsers, s.total)}</div>
      <div><h3 style="font-size:12px;color:#666;margin-bottom:10px;text-transform:uppercase">Sistemas</h3>\${barras(s.oses, s.total)}</div>
      <div><h3 style="font-size:12px;color:#666;margin-bottom:10px;text-transform:uppercase">Países</h3>\${barras(s.countries, s.total)}</div>
    </div>
    <div>
      <h3 style="font-size:12px;color:#666;margin-bottom:10px;text-transform:uppercase">Últimos Cliques</h3>
      <div class="clicks-list">
        \${s.recent.map(c => \`<div class="click-item">
          <div style="width:8px;height:8px;border-radius:50%;background:\${c.is_unique ? '#34d399' : '#555'}"></div>
          <div class="click-info"><strong>\${c.device}</strong> · \${c.browser} · \${c.os} · \${c.city}, \${c.country}</div>
          <div class="click-time">\${new Date(c.clicked_at).toLocaleString('pt-BR')}</div>
        </div>\`).join('') || '<div class="empty">Sem cliques ainda</div>'}
      </div>
    </div>
  \`;
}

async function loadLiveClicks() {
  const links = await fetch('/api/links').then(r=>r.json());
  const allClicks = [];
  for (const l of links) {
    const clicks = await fetch('/api/links/'+l.id+'/clicks').then(r=>r.json());
    clicks.forEach(c => allClicks.push({...c, linkName: l.name}));
  }
  allClicks.sort((a,b) => new Date(b.clicked_at) - new Date(a.clicked_at));
  const el = document.getElementById('live-clicks-list');
  if (!allClicks.length) { el.innerHTML = '<div class="empty">Nenhum clique ainda. Compartilhe seus links!</div>'; return; }
  el.innerHTML = '<div class="clicks-list">' + allClicks.slice(0,50).map(c => \`<div class="click-item">
    <div style="width:8px;height:8px;border-radius:50%;background:\${c.is_unique ? '#34d399' : '#555'}"></div>
    <div class="click-info">
      <strong>\${c.linkName}</strong> · \${c.device} · \${c.browser} · \${c.os}<br>
      <span style="color:#666">\${c.city}, \${c.country} · \${c.ip}</span>
    </div>
    <div class="click-time">\${new Date(c.clicked_at).toLocaleString('pt-BR')}</div>
  </div>\`).join('') + '</div>';
}

function copiarLink(url) {
  navigator.clipboard.writeText(url).then(() => {
    const t = document.getElementById('copy-toast');
    t.style.display = 'block';
    setTimeout(() => t.style.display = 'none', 2000);
  });
}

function fecharModal(e) {
  if (e.target === document.getElementById('modal-overlay')) {
    document.getElementById('modal-overlay').classList.remove('open');
  }
}

// Auto-refresh a cada 10s
setInterval(() => {
  if (currentPage === 'dashboard') loadDashboard();
  if (currentPage === 'clicks') loadLiveClicks();
}, 10000);

loadDashboard();
</script>
</body>
</html>`;
}

app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
