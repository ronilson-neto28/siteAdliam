/* =========================================================
   Página /admin — publicação de artigos
   ========================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return [].slice.call(document.querySelectorAll(s)); };

  var estado = {
    categorias: [],
    hoje: '',
    editando: null,        // slug do artigo em edição
    imagemAtual: null,     // arquivo de capa já publicado (edição)
    imagemNova: null,      // data URL da imagem escolhida
    removerImagem: false,
    alterado: false,
  };

  /* ---------------------------------------------------------
     Comunicação com o servidor
     --------------------------------------------------------- */
  function api(caminho, metodo, dados) {
    return fetch(caminho, {
      method: metodo || 'GET',
      headers: dados ? { 'Content-Type': 'application/json' } : {},
      body: dados ? JSON.stringify(dados) : undefined,
      credentials: 'same-origin',
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && caminho !== '/api/login') mostrarLogin(caminho === '/api/sessao' ? '' : 'Sua sessão expirou. Entre de novo.');
        return { ok: r.ok, status: r.status, dados: j };
      });
    }).catch(function () {
      return { ok: false, status: 0, dados: { erro: 'Sem conexão com o site. Verifique a internet e tente de novo.' } };
    });
  }

  function carregando(on) { $('#carregando').hidden = !on; }

  /* ---------------------------------------------------------
     Login
     --------------------------------------------------------- */
  function mostrarLogin(msg) {
    $('#app').hidden = true;
    $('#previa').hidden = true;
    $('#tela-login').hidden = false;
    $('#login-erro').textContent = msg || '';
    setTimeout(function () { $('#senha').focus(); }, 50);
  }

  $('#form-login').addEventListener('submit', function (e) {
    e.preventDefault();
    var senha = $('#senha').value;
    if (!senha) { $('#login-erro').textContent = 'Digite a senha.'; return; }
    var btn = this.querySelector('button');
    btn.disabled = true;
    api('/api/login', 'POST', { senha: senha }).then(function (r) {
      btn.disabled = false;
      if (!r.ok) { $('#login-erro').textContent = r.dados.erro || 'Não foi possível entrar.'; return; }
      $('#senha').value = '';
      iniciar();
    });
  });

  $('#sair').addEventListener('click', function () {
    if (estado.alterado && !confirm('Há alterações não publicadas. Sair mesmo assim?')) return;
    api('/api/logout', 'POST', {}).then(function () { estado.alterado = false; mostrarLogin(''); });
  });

  /* ---------------------------------------------------------
     Início
     --------------------------------------------------------- */
  function iniciar() {
    api('/api/sessao').then(function (r) {
      if (r.status === 503) { mostrarLogin(r.dados.erro); return; }
      if (!r.ok) { if (r.status !== 401) mostrarLogin(r.dados.erro); return; }
      var d = r.dados;
      estado.categorias = d.categorias;
      estado.hoje = d.hoje;
      var sel = $('#categoria');
      sel.innerHTML = '<option value="">Selecione…</option>' + d.categorias.map(function (c) {
        return '<option>' + c + '</option>';
      }).join('');
      if (d.modo === 'local') { $('#modo').textContent = 'Modo de teste'; $('#modo').hidden = false; }
      $('#ver-site').href = d.site + '/';
      limparFormulario();
      $('#tela-login').hidden = true;
      $('#app').hidden = false;
    });
    fetch('prompt-chatgpt.md', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) { $('#prompt').value = t; });
  }

  /* ---------------------------------------------------------
     Abas
     --------------------------------------------------------- */
  var abas = $$('.abas [role="tab"]');
  function abrirAba(tab) {
    abas.forEach(function (t) {
      var sel = t === tab;
      t.setAttribute('aria-selected', sel ? 'true' : 'false');
      t.tabIndex = sel ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !sel;
    });
    if (tab.id === 'tab-lista') carregarLista();
    window.scrollTo(0, 0);
  }
  abas.forEach(function (t, i) {
    t.addEventListener('click', function () { abrirAba(t); });
    t.addEventListener('keydown', function (e) {
      var n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
      if (n === null) return;
      n = (n + abas.length) % abas.length;
      abas[n].focus(); abrirAba(abas[n]);
    });
  });

  /* ---------------------------------------------------------
     Colar o bloco do ChatGPT
     --------------------------------------------------------- */
  function semAcento(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  function interpretar(txt) {
    var s = String(txt || '').replace(/\r\n?/g, '\n').trim();
    var cerca = s.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
    if (cerca) s = cerca[1].trim();
    var ini = s.indexOf('---');
    if (ini > 0) s = s.slice(ini);
    var m = s.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) return null;
    var meta = {};
    m[1].split('\n').forEach(function (linha) {
      var mm = linha.match(/^\s*([^:]+?)\s*:\s*(.*)$/);
      if (!mm) return;
      var chave = semAcento(mm[1]).toLowerCase().replace(/[\s-]+/g, '_').replace(/\*/g, '');
      var v = mm[2].trim().replace(/^["'](.*)["']$/, '$1');
      if (/^\(.*\)$/.test(v)) return; // texto de exemplo do modelo
      meta[chave] = v;
    });
    return { meta: meta, texto: m[2].trim() };
  }

  function categoriaDe(v) {
    var alvo = semAcento(v).toLowerCase().trim();
    for (var i = 0; i < estado.categorias.length; i++) {
      if (semAcento(estado.categorias[i]).toLowerCase() === alvo) return estado.categorias[i];
    }
    return '';
  }

  function preencher() {
    var r = interpretar($('#colar').value);
    var msg = $('#colar-msg');
    if (!r) {
      msg.textContent = 'Não encontrei o bloco. Copie o bloco inteiro, incluindo as linhas com ---.';
      msg.style.color = 'var(--erro)';
      return;
    }
    var m = r.meta;
    if (m.titulo) $('#titulo').value = m.titulo;
    if (m.resumo) $('#resumo').value = m.resumo;
    if (m.categoria) $('#categoria').value = categoriaDe(m.categoria);
    if (m.autor) $('#autor').value = m.autor;
    if (m.data && /^\d{4}-\d{2}-\d{2}$/.test(m.data)) $('#data').value = m.data;
    if (m.imagem_alt) $('#imagem_alt').value = m.imagem_alt;
    if (m.imagem_credito) $('#imagem_credito').value = m.imagem_credito;
    if (r.texto) $('#texto').value = r.texto;
    contar();
    estado.alterado = true;
    var faltam = [];
    if (!$('#titulo').value) faltam.push('título');
    if (!$('#resumo').value) faltam.push('resumo');
    if (!$('#categoria').value) faltam.push('categoria');
    if (!$('#texto').value) faltam.push('texto');
    msg.style.color = faltam.length ? 'var(--erro)' : 'var(--ok)';
    msg.textContent = faltam.length ? 'Campos preenchidos. Falta: ' + faltam.join(', ') + '.' : 'Campos preenchidos. Confira abaixo.';
    esconderMensagens();
  }
  $('#btn-preencher').addEventListener('click', preencher);
  $('#colar').addEventListener('paste', function () { setTimeout(preencher, 30); });

  /* ---------------------------------------------------------
     Formulário
     --------------------------------------------------------- */
  function contar() {
    [['titulo', 10, 140], ['resumo', 30, 300]].forEach(function (c) {
      var n = $('#' + c[0]).value.trim().length;
      var el = $('#c-' + c[0]);
      el.textContent = n + ' / ' + c[2];
      el.classList.toggle('alerta', n > 0 && (n < c[1] || n > c[2]));
    });
  }
  ['titulo', 'resumo'].forEach(function (id) { $('#' + id).addEventListener('input', contar); });
  $('#form-artigo').addEventListener('input', function () { estado.alterado = true; });

  function esconderMensagens() { $('#erros').hidden = true; $('#resultado').hidden = true; }

  function mostrarErros(lista) {
    var box = $('#erros');
    box.querySelector('ul').innerHTML = lista.map(function (e) {
      return '<li>' + String(e).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }) + '</li>';
    }).join('');
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function limparFormulario() {
    $('#form-artigo').reset();
    $('#colar').value = '';
    $('#colar-msg').textContent = '';
    $('#data').value = estado.hoje;
    $('#autor').value = 'AF Advogados';
    estado.editando = null;
    estado.imagemAtual = null;
    estado.imagemNova = null;
    estado.removerImagem = false;
    estado.alterado = false;
    $('#editando').hidden = true;
    $('#cartao-colar').hidden = false;
    $('#btn-publicar').textContent = 'Publicar no site';
    $('#previa-publicar').textContent = 'Publicar no site';
    mostrarCapa(null);
    contar();
    $('#erros').hidden = true;
  }

  function coletar() {
    return {
      titulo: $('#titulo').value.trim(),
      resumo: $('#resumo').value.trim(),
      categoria: $('#categoria').value,
      data: $('#data').value,
      autor: $('#autor').value.trim(),
      texto: $('#texto').value,
      imagem_alt: $('#imagem_alt').value.trim(),
      imagem_credito: $('#imagem_credito').value.trim(),
      slug: estado.editando || undefined,
      substituir: !!estado.editando,
      remover_imagem: estado.removerImagem,
    };
  }

  /* ---------------------------------------------------------
     Imagem de capa
     --------------------------------------------------------- */
  function mostrarCapa(src) {
    var img = $('#capa-img');
    if (src) { img.src = src; img.hidden = false; $('#capa-vazia').hidden = true; }
    else { img.removeAttribute('src'); img.hidden = true; $('#capa-vazia').hidden = false; }
    $('#remover-imagem').hidden = !src;
  }

  function reduzirImagem(arquivo) {
    var max = 1800;
    var viaCanvas = function (fonte, w, h) {
      var esc = Math.min(1, max / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * esc); c.height = Math.round(h * esc);
      c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.9);
    };
    if (window.createImageBitmap) {
      return createImageBitmap(arquivo, { imageOrientation: 'from-image' }).then(function (b) { return viaCanvas(b, b.width, b.height); });
    }
    return new Promise(function (ok, falha) {
      var u = URL.createObjectURL(arquivo);
      var im = new Image();
      im.onload = function () { ok(viaCanvas(im, im.naturalWidth, im.naturalHeight)); URL.revokeObjectURL(u); };
      im.onerror = falha;
      im.src = u;
    });
  }

  $('#imagem').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { alert('Use uma imagem JPG, PNG ou WebP.'); return; }
    if (f.size > 25 * 1024 * 1024) { alert('Imagem grande demais (máx. 25 MB).'); return; }
    carregando(true);
    reduzirImagem(f).then(function (url) {
      estado.imagemNova = url;
      estado.removerImagem = false;
      estado.alterado = true;
      mostrarCapa(url);
      if (!$('#imagem_alt').value) $('#imagem_alt').focus();
    }).catch(function () { alert('Não foi possível ler essa imagem. Tente outro arquivo.'); })
      .then(function () { carregando(false); });
  });

  $('#remover-imagem').addEventListener('click', function () {
    if (estado.imagemNova) estado.imagemNova = null;
    if (estado.imagemAtual) estado.removerImagem = true;
    estado.alterado = true;
    mostrarCapa(null);
  });

  /* ---------------------------------------------------------
     Pré-visualização
     --------------------------------------------------------- */
  var focoAntes = null;
  function previsualizar() {
    var d = coletar();
    if (!d.titulo) { mostrarErros(['Preencha o título.']); return; }
    d.imagem_nova = !!estado.imagemNova;
    d.imagem_atual = estado.imagemAtual;
    carregando(true);
    Promise.all([api('/api/artigos/previa', 'POST', d), api('/api/artigos/validar', 'POST', d)]).then(function (rs) {
      carregando(false);
      var p = rs[0], v = rs[1];
      if (!p.ok) { mostrarErros([p.dados.erro || 'Não foi possível gerar a prévia.']); return; }
      var html = p.dados.html;
      if (estado.imagemNova) html = html.split('__CAPA_PREVIA__').join(estado.imagemNova);
      // Links da prévia abrem em outra aba
      html = html.replace('<head>', '<head><base target="_blank">');
      $('#previa-frame').srcdoc = html;
      var st = $('#previa-status');
      var valido = v.ok && v.dados.valido;
      if (valido) {
        st.textContent = 'É assim que o artigo vai aparecer no site.';
        st.classList.remove('alerta');
        $('#erros').hidden = true;
      } else {
        st.textContent = 'Há itens para corrigir antes de publicar. Volte e confira a lista em vermelho.';
        st.classList.add('alerta');
        mostrarErros(v.dados.erros || [v.dados.erro || 'Verifique os campos.']);
      }
      $('#previa-publicar').disabled = !valido;
      focoAntes = document.activeElement;
      $('#previa').hidden = false;
      document.body.style.overflow = 'hidden';
      $('#previa-voltar').focus();
    });
  }
  function fecharPrevia() {
    $('#previa').hidden = true;
    document.body.style.overflow = '';
    if (focoAntes) focoAntes.focus();
  }
  $('#btn-previa').addEventListener('click', previsualizar);
  $('#previa-voltar').addEventListener('click', fecharPrevia);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#previa').hidden) fecharPrevia(); });

  /* ---------------------------------------------------------
     Publicar / rascunho
     --------------------------------------------------------- */
  function enviar(rascunho) {
    var d = coletar();
    d.rascunho = !!rascunho;
    if (estado.imagemNova) d.imagem_base64 = estado.imagemNova;
    var pergunta = rascunho
      ? 'Salvar como rascunho? O artigo NÃO vai aparecer no site.'
      : estado.editando ? 'Atualizar este artigo no site agora?' : 'Publicar este artigo no site agora?';
    if (!confirm(pergunta)) return;
    esconderMensagens();
    carregando(true);
    api('/api/artigos', 'POST', d).then(function (r) {
      carregando(false);
      if (!r.ok) { if (!$('#previa').hidden) fecharPrevia(); mostrarErros(r.dados.erros || [r.dados.erro || 'Não foi possível publicar.']); return; }
      if (!$('#previa').hidden) fecharPrevia();
      var res = r.dados;
      limparFormulario();
      var box = $('#resultado');
      box.innerHTML = '';
      var b = document.createElement('b');
      b.textContent = res.mensagem + ' ';
      box.appendChild(b);
      if (res.publicado) {
        var a = document.createElement('a');
        a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
        a.textContent = 'Ver o artigo';
        box.appendChild(a);
      }
      box.hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  $('#btn-publicar').addEventListener('click', function () { enviar(false); });
  $('#btn-rascunho').addEventListener('click', function () { enviar(true); });
  $('#previa-publicar').addEventListener('click', function () { enviar(false); });

  /* ---------------------------------------------------------
     Lista de artigos
     --------------------------------------------------------- */
  function dataBr(d) { var p = String(d || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : d; }

  function carregarLista(msg) {
    var tb = $('#tabela tbody');
    tb.innerHTML = '<tr><td colspan="5" class="dica">Carregando…</td></tr>';
    $('#tabela').hidden = false;
    $('#lista-vazia').hidden = true;
    var lm = $('#lista-msg');
    lm.hidden = !msg; lm.textContent = msg || '';
    api('/api/artigos').then(function (r) {
      if (!r.ok) { tb.innerHTML = ''; lm.hidden = false; lm.className = 'msg-erro-box'; lm.textContent = r.dados.erro || 'Não foi possível carregar.'; return; }
      lm.className = 'msg-ok';
      var lista = r.dados.artigos;
      tb.innerHTML = '';
      if (!lista.length) { $('#tabela').hidden = true; $('#lista-vazia').hidden = false; return; }
      lista.forEach(function (a) {
        var tr = document.createElement('tr');
        var td = function (txt) { var c = document.createElement('td'); c.textContent = txt; tr.appendChild(c); return c; };
        td(a.titulo).style.fontWeight = '500';
        td(a.categoria);
        td(dataBr(a.data));
        var st = td('');
        st.innerHTML = a.publicado ? '<span class="st st--pub">Publicado</span>' : '<span class="st st--ras">Rascunho</span>';
        var ac = td('');
        var bt = function (txt, fn) { var b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = txt; b.addEventListener('click', fn); ac.appendChild(b); };
        bt('Editar', function () { editar(a.slug); });
        if (a.publicado) {
          var l = document.createElement('a'); l.href = a.url; l.target = '_blank'; l.rel = 'noopener'; l.className = 'link'; l.textContent = 'Ver'; ac.appendChild(l);
          bt('Tirar do ar', function () { alternar(a, 'despublicar'); });
        } else {
          bt('Publicar', function () { alternar(a, 'republicar'); });
        }
        tb.appendChild(tr);
      });
    });
  }
  $('#atualizar-lista').addEventListener('click', function () { carregarLista(); });

  function alternar(a, acao) {
    var q = acao === 'despublicar'
      ? 'Tirar do ar o artigo "' + a.titulo + '"? Ele continua salvo como rascunho.'
      : 'Publicar no site o artigo "' + a.titulo + '"?';
    if (!confirm(q)) return;
    carregando(true);
    api('/api/artigos/' + a.slug + '/' + acao, 'POST', {}).then(function (r) {
      carregando(false);
      if (!r.ok) { alert((r.dados.erros || [r.dados.erro || 'Não foi possível concluir.']).join('\n')); return; }
      carregarLista(r.dados.mensagem);
    });
  }

  function editar(slug) {
    if (estado.alterado && !confirm('Há alterações não publicadas no formulário. Descartar e editar este artigo?')) return;
    carregando(true);
    api('/api/artigos/' + slug).then(function (r) {
      carregando(false);
      if (!r.ok) { alert(r.dados.erro || 'Não foi possível abrir o artigo.'); return; }
      var a = r.dados;
      limparFormulario();
      estado.editando = slug;
      estado.imagemAtual = a.imagem;
      $('#titulo').value = a.titulo;
      $('#resumo').value = a.resumo;
      $('#categoria').value = categoriaDe(a.categoria);
      $('#data').value = a.data;
      $('#autor').value = a.autor;
      $('#texto').value = a.texto;
      $('#imagem_alt').value = a.imagem_alt;
      $('#imagem_credito').value = a.imagem_credito;
      mostrarCapa(a.imagem ? '/img/artigos/' + a.imagem : null);
      $('#editando-t').textContent = a.titulo + (a.publicado ? '' : ' (rascunho)');
      $('#editando').hidden = false;
      $('#cartao-colar').hidden = true;
      $('#btn-publicar').textContent = a.publicado ? 'Atualizar no site' : 'Publicar no site';
      $('#previa-publicar').textContent = $('#btn-publicar').textContent;
      contar();
      estado.alterado = false;
      abrirAba($('#tab-novo'));
    });
  }
  $('#cancelar-edicao').addEventListener('click', function () {
    if (estado.alterado && !confirm('Descartar as alterações?')) return;
    limparFormulario();
  });

  /* ---------------------------------------------------------
     Prompt
     --------------------------------------------------------- */
  $('#copiar-prompt').addEventListener('click', function () {
    var t = $('#prompt').value;
    var feito = function () { $('#prompt-msg').textContent = 'Copiado! Cole no ChatGPT.'; setTimeout(function () { $('#prompt-msg').textContent = ''; }, 4000); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(feito, function () { $('#prompt').select(); document.execCommand('copy'); feito(); });
    else { $('#prompt').select(); document.execCommand('copy'); feito(); }
  });

  window.addEventListener('beforeunload', function (e) {
    if (estado.alterado && !$('#app').hidden) { e.preventDefault(); e.returnValue = ''; }
  });

  iniciar();
})();
