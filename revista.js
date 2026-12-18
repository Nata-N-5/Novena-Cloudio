// Revista de la novena: las páginas del PDF (Assets/novena, tools/novena-desde-pdf.py) con cambio de
// página tipo revista (StPageFlip).
//
// El botón "Siguiente" recorre la novena en orden (tools/novena-config.json): oración para todos los
// días → consideración del día que toca → Virgen → San José → gozos → Niño Jesús. Se resalta el título
// de la parte en la que van. El día sale de la fecha (16 de diciembre = día 1) y se puede cambiar.
// En los gozos se resalta la estrofa: con "Cantar y seguir" la revista se cierra, Cloudio canta y, al
// terminar, se vuelve a abrir con la estrofa siguiente resaltada.
const BASE = 'Assets/novena/';
const CIERRE_MS = 450; // lo que dura la animación de abrir o cerrar
// Zoom máximo (en el celular, con una sola página, se puede acercar más para leer), desde cuándo se cargan
// las páginas en alta resolución, a cuánto acerca el doble toque y los ms máximos entre los dos toques
const ZOOM = { max: 3, maxCelular: 5, hd: 1.3, dobleToque: 2.5, dobleToqueMs: 320 };
const zoomMax = () => (window.innerWidth < 760 ? ZOOM.maxCelular : ZOOM.max);
const INICIO = { mes: 12, dia: 16 }; // primer día de la novena
const DIAS = 9;
const GUARDADO = 'cloudio-novena'; // localStorage: por dónde van hoy

const $ = (id) => document.getElementById(id);

// Oraciones de los botones "Ver …": cada parte la dice quien dirige ('guia') o la responden todos ('todos')
const ORACIONES = {
  padre: {
    titulo: 'Padre Nuestro',
    partes: [
      ['guia', 'Padre nuestro, que estás en el cielo,\nsantificado sea tu Nombre;\nvenga a nosotros tu Reino;\nhágase tu voluntad en la tierra como en el cielo.'],
      ['todos', 'Danos hoy nuestro pan de cada día;\nperdona nuestras ofensas,\ncomo también nosotros perdonamos a los que nos ofenden;\nno nos dejes caer en la tentación,\ny líbranos del mal. Amén.'],
    ],
  },
  ave: {
    titulo: 'Ave María',
    partes: [
      ['guia', 'Dios te salve, María,\nllena eres de gracia;\nel Señor es contigo.\nBendita Tú eres\nentre todas las mujeres,\ny bendito es el fruto de tu vientre, Jesús.'],
      ['todos', 'Santa María, Madre de Dios,\nruega por nosotros, pecadores,\nahora y en la hora de nuestra muerte. Amén.'],
    ],
  },
  gloria: {
    titulo: 'Gloria al Padre',
    partes: [
      ['guia', 'Gloria al Padre, y al Hijo\ny al Espíritu Santo.'],
      ['todos', 'Como era en el principio, ahora y siempre,\npor los siglos de los siglos. Amén.'],
    ],
  },
};

// Día de la novena según la fecha: 16 dic = 1 … 24 dic = 9 (antes del 16 → 1, después del 24 → 9)
export function diaDeHoy(fecha = new Date()) {
  const inicio = new Date(fecha.getFullYear(), INICIO.mes - 1, INICIO.dia);
  const hoy = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  return Math.min(DIAS, Math.max(1, Math.round((hoy - inicio) / 86400000) + 1));
}

const hoyClave = () => new Date().toLocaleDateString('sv'); // AAAA-MM-DD

// cantar(listo): Cloudio canta el gozo y llama a listo() cuando termina (o si lo detienen)
export function createRevista({ cantar, onOpenChange }) {
  const root = $('revista');
  const bookEl = $('rv-libro');
  const prevBtn = $('rv-ant');
  const nextBtn = $('rv-sig');
  const nextLabel = nextBtn.querySelector('.label');
  const pager = $('rv-pag');
  const hint = $('rv-aviso');
  const steps = $('rv-pasos');
  const daySelect = $('rv-dia');
  const visor = $('rv-visor');
  const escena = $('rv-escena');
  const zoomVal = $('rv-zoom-val').querySelector('span');
  const zoomOut = $('rv-menos');
  const zoomIn = $('rv-mas');

  let data = null;
  let pageFlip = null;
  let seq = []; // estrofas que se resaltan en orden (gozos y la despedida; el estribillo lo canta Cloudio)
  let secs = []; // partes de la novena en orden
  let dia = diaDeHoy();
  let paso = -1; // parte en la que van (índice en secs); -1 = portada, secs.length = terminaron
  let current = -1; // estrofa de los gozos resaltada (índice en seq)
  let open = false;
  let singing = false;
  let building = null;
  let zoom = 1;
  let hdLoaded = false;

  // Botón "Novena" de la pantalla principal: dice qué día toca
  const mainLabel = $('novena')?.querySelector('.label');
  const setMainLabel = () => mainLabel && (mainLabel.textContent = `Novena · Día ${dia}`);
  setMainLabel();

  for (let d = 1; d <= DIAS; d++) {
    const fecha = new Date(2000, INICIO.mes - 1, INICIO.dia + d - 1);
    daySelect.add(new Option(`Día ${d} · ${fecha.getDate()} dic`, d));
  }
  daySelect.value = dia;

  // --- Datos y páginas ---
  async function build() {
    data = await (await fetch(BASE + 'novena.json')).json();
    seq = data.estrofas.filter((e) => e.tipo !== 'estribillo');
    secs = data.secciones ?? [];
    const pages = [];
    for (let i = 1; i <= data.paginas; i++) {
      const page = document.createElement('div');
      page.className = 'rv-pagina';
      if (i === 1) page.dataset.density = 'hard';
      const img = document.createElement('img');
      img.src = `${BASE}pagina-${String(i).padStart(2, '0')}.jpg`;
      img.alt = `Página ${i} de la novena`;
      img.draggable = false;
      page.append(img);
      // Oraciones que no están en el PDF: el texto va encima del fondo
      const extra = data.extras?.find((x) => x.pagina === i);
      if (extra) {
        const box = document.createElement('div');
        box.className = 'rv-extra';
        const title = document.createElement('h2');
        extra.titulo.forEach((t, n) => {
          if (n) title.append(document.createElement('br'));
          title.append(t);
        });
        const s = secs.find((x) => x.pagina === i);
        if (s) title.append(mark({ sec: s.id }));
        box.append(title);
        for (const t of extra.parrafos) {
          const p = document.createElement('p');
          p.textContent = t;
          box.append(p);
        }
        page.append(box);
      }
      for (const [k, e] of seq.entries()) if (e.pagina === i) page.append(mark({ k }, e.caja));
      for (const s of secs) if (s.pagina === i && s.caja) page.append(mark({ sec: s.id }, s.caja));
      for (const d of data.dias ?? []) if (d.pagina === i) page.append(mark({ dia: d.dia }, d.caja));
      bookEl.append(page);
      pages.push(page);
    }
    restore();
    buildSteps();
    sizeBook();
    pageFlip = new St.PageFlip(bookEl, {
      width: 578, height: Math.round(578 / data.proporcion),
      size: 'stretch', minWidth: 180, maxWidth: 6000, minHeight: 250, maxHeight: 9000,
      showCover: true, usePortrait: true, autoSize: true, maxShadowOpacity: 0.55,
      flippingTime: 850, mobileScrollSupport: false, drawShadow: true,
    });
    pageFlip.loadFromHTML(pages);
    sizeBook();
    pageFlip.on('flip', onPageChange);
    pageFlip.on('changeOrientation', onPageChange);
    if (paso >= 0 && paso < secs.length) pageFlip.turnToPage(paginaActual() - 1);
    onPageChange();
    visor.scrollTo(0, 0);
  }

  // Resaltado: con caja (fracciones de la página) se ubica solo; sin caja cubre a su contenedor (un título)
  function mark(dataset, caja) {
    const el = document.createElement('div');
    el.className = 'rv-resalte' + (dataset.k === undefined ? ' rv-titulo' : '');
    Object.assign(el.dataset, dataset);
    if (caja) {
      const [x0, y0, x1, y1] = caja;
      Object.assign(el.style, { left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` });
    } else el.classList.add('rv-relleno');
    return el;
  }

  // Barra de pasos: una pastilla por parte, se puede saltar a cualquiera
  function buildSteps() {
    steps.querySelectorAll('.rv-paso').forEach((b) => b.remove());
    secs.forEach((s, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rv-paso';
      b.dataset.i = i;
      b.title = s.titulo;
      b.addEventListener('click', () => goTo(i));
      steps.append(b);
    });
  }

  // --- Por dónde van hoy: si cierran la página y vuelven, siguen donde iban ---
  function save() {
    try {
      localStorage.setItem(GUARDADO, JSON.stringify({ fecha: hoyClave(), dia, paso, current }));
    } catch {}
  }
  function restore() {
    try {
      const s = JSON.parse(localStorage.getItem(GUARDADO));
      if (s?.fecha !== hoyClave()) return;
      dia = s.dia ?? dia;
      paso = Math.min(s.paso ?? -1, secs.length);
      current = s.current ?? -1;
      daySelect.value = dia;
      setMainLabel();
    } catch {}
  }

  // --- Páginas ---
  // Ancho del libro para que entre en la pantalla (dos páginas, o una si la pantalla es angosta) × zoom
  function sizeBook() {
    if (!data) return;
    const stepsH = steps.offsetHeight + parseFloat(getComputedStyle(steps).marginTop) + 14;
    // botones de oraciones: a la derecha en pantallas anchas (se deja el mismo espacio a cada lado para
    // que el libro siga centrado) o en fila debajo del libro
    const orac = $('rv-oraciones');
    const lateral = getComputedStyle(orac).position === 'absolute';
    const availH = window.innerHeight - 150 - stepsH - (lateral ? 0 : orac.offsetHeight + 14);
    const availW = window.innerWidth - 32 - (lateral ? 2 * (orac.offsetWidth + 40) : 0);
    const spread = availW > availH * data.proporcion * 1.35 ? 2 : 1;
    const w = Math.floor(Math.min(availW, availH * data.proporcion * spread) * zoom);
    const h = Math.floor(w / spread / data.proporcion);
    escena.style.width = `${w}px`; // StPageFlip ocupa el 100 % del ancho de su contenedor
    // StPageFlip pone dos páginas si el ancho pasa de 2 × minWidth: con una sola página (pantalla angosta)
    // se sube minWidth para que siga en una página aunque el zoom la agrande
    if (pageFlip) pageFlip.getSettings().minWidth = spread === 1 ? Math.ceil(w / 2) + 1 : 180;
    bookEl.style.height = `${h}px`;
    visor.style.width = `${Math.min(availW, w)}px`;
    visor.style.height = `${Math.min(availH, h)}px`;
  }

  function visiblePages() {
    const i = pageFlip.getCurrentPageIndex();
    if (pageFlip.getOrientation() === 'portrait' || i === 0) return [i + 1];
    return [i + 1, i + 2].filter((p) => p <= data.paginas);
  }
  const pageVisible = (p) => visiblePages().includes(p);
  const isVisible = (k) => k >= 0 && pageVisible(seq[k].pagina);

  const sec = () => secs[paso];
  const diaInfo = () => data.dias?.find((d) => d.dia === dia);
  const sectionPage = (i) => (secs[i].id === 'consideracion' ? diaInfo()?.pagina ?? secs[i].pagina : secs[i].pagina);
  // Páginas que ocupa una parte: la consideración larga y los gozos (5, 6 y 7) ocupan varias
  const sectionPages = (i) => {
    if (secs[i].id === 'consideracion') return diaInfo()?.paginas ?? [secs[i].pagina];
    if (secs[i].id === 'gozos' && seq.length) return [...new Set(seq.map((e) => e.pagina))];
    return [sectionPage(i)];
  };
  const sectionVisible = (i) => sectionPages(i).some(pageVisible);
  // Página donde van: en los gozos, la de la estrofa resaltada
  const paginaActual = () => (isGozos() && seq[current] ? seq[current].pagina : sectionPage(paso));
  const isGozos = () => sec()?.id === 'gozos';

  // Al cambiar de página a mano: en los gozos, si la estrofa resaltada ya no se ve, se resalta la primera que se vea
  function onPageChange() {
    if (isGozos() && !isVisible(current)) {
      const shown = visiblePages();
      const k = seq.findIndex((e) => shown.includes(e.pagina));
      if (k >= 0) current = k;
    }
    render();
  }

  const corto = (s) => (s.id === 'consideracion' ? `Día ${dia}` : s.corto);
  const titulo = (s) => (s.id === 'consideracion' ? `Consideración del día ${dia}` : s.titulo);

  // Páginas de la parte actual que todavía no se han mostrado (consideraciones largas)
  function morePages() {
    const last = Math.max(...visiblePages());
    return sectionPages(paso).some((p) => p > last);
  }

  function render() {
    if (!pageFlip) return;
    const total = pageFlip.getPageCount();
    const shown = visiblePages();
    pager.textContent = shown.length > 1 ? `${shown[0]}–${shown[1]} / ${total}` : `${shown[0]} / ${total}`;
    prevBtn.disabled = pageFlip.getCurrentPageIndex() === 0;

    const s = sec();
    const here = s && sectionVisible(paso);
    for (const m of bookEl.querySelectorAll('.rv-resalte')) {
      let on = false;
      if (m.dataset.k !== undefined) on = isGozos() && +m.dataset.k === current;
      else if (m.dataset.sec) on = s?.id === m.dataset.sec;
      else if (m.dataset.dia) on = s?.id === 'consideracion' && +m.dataset.dia === dia;
      m.classList.toggle('on', on);
    }
    for (const b of steps.querySelectorAll('.rv-paso')) {
      const i = +b.dataset.i;
      b.textContent = corto(secs[i]);
      b.classList.toggle('actual', i === paso);
      b.classList.toggle('hecho', i < paso);
      if (i === paso) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    }
    const act = steps.querySelector('.rv-paso.actual');
    if (act) steps.scrollTo({ left: act.offsetLeft - (steps.clientWidth - act.offsetWidth) / 2, behavior: 'smooth' });

    const gozoNow = isGozos() && current >= 0 && here;
    root.classList.toggle('rv-gozos', gozoNow);
    hint.hidden = false;
    const n = `Paso ${paso + 1} de ${secs.length}`;
    if (paso < 0) {
      nextLabel.textContent = 'Empezar la novena';
      hint.textContent = `Hoy rezamos el día ${dia} de la novena`;
    } else if (paso >= secs.length) {
      nextLabel.textContent = 'Volver a empezar';
      hint.textContent = dia < DIAS ? `¡Terminamos el día ${dia}! Mañana sigue el día ${dia + 1}` : '¡Terminamos la novena! Feliz Navidad';
    } else if (!here) {
      nextLabel.textContent = `Volver a: ${corto(s)}`;
      hint.textContent = `Van en ${titulo(s)} (${n.toLowerCase()})`;
    } else if (gozoNow) {
      nextLabel.textContent = seq[current].tipo === 'final' ? 'Cantar y terminar' : 'Cantar y seguir';
      const g = seq.slice(0, current + 1).filter((e) => e.tipo === 'gozo').length;
      hint.textContent = seq[current].tipo === 'final'
        ? 'Lean la despedida y pulsen el botón: Cloudio canta por última vez'
        : `Gozo ${g} de ${seq.filter((e) => e.tipo === 'gozo').length}: léanlo y pulsen el botón, Cloudio canta el estribillo`;
    } else {
      const nextSec = secs[paso + 1];
      nextLabel.textContent = morePages() ? 'Seguir leyendo' : nextSec ? `Siguiente: ${corto(nextSec)}` : 'Terminar';
      hint.textContent = `${n} · ${titulo(s)}`;
    }
    nextBtn.disabled = singing;
  }

  function flipTo(page) {
    if (!pageVisible(page)) pageFlip.flip(page - 1);
  }

  // Ir a una parte de la novena
  function goTo(i) {
    if (singing || !pageFlip) return;
    paso = i;
    if (isGozos()) current = 0;
    flipTo(sectionPage(i));
    save();
    render();
    setTimeout(showHighlight, 900);
  }

  function next() {
    if (singing || !pageFlip) return;
    if (paso < 0 || paso >= secs.length) return goTo(0);
    if (!sectionVisible(paso)) {
      // vuelve a donde iban: en los gozos, a la página de la estrofa resaltada
      flipTo(paginaActual());
      setTimeout(showHighlight, 900);
      return;
    }
    if (isGozos() && current >= 0) return singAndContinue();
    if (morePages()) return pageFlip.flipNext();
    if (paso + 1 < secs.length) return goTo(paso + 1);
    paso = secs.length; // terminaron
    save();
    render();
  }

  // Cloudio canta y luego sigue con la estrofa siguiente (o con la parte siguiente al acabar los gozos)
  function singAndContinue() {
    singing = true;
    const done = current;
    setOpen(false);
    cantar(() => {
      singing = false;
      setOpen(true);
      if (done + 1 < seq.length) {
        current = done + 1;
        save();
        setTimeout(() => {
          if (!isVisible(current)) pageFlip.flip(seq[current].pagina - 1);
          render();
          setTimeout(showHighlight, 900); // con zoom, lleva la vista a la estrofa (después de pasar la página)
        }, CIERRE_MS);
      } else {
        current = -1;
        setTimeout(() => (paso + 1 < secs.length ? goTo(paso + 1) : next()), CIERRE_MS);
      }
    });
  }

  function setOpen(value) {
    open = value;
    if (!value) $('rv-rezo').hidden = true; // al cerrar el libro se cierra también la oración
    root.hidden = false;
    requestAnimationFrame(() => root.classList.toggle('rv-abierta', value));
    if (!value) setTimeout(() => !open && (root.hidden = true), CIERRE_MS);
    onOpenChange?.(value);
  }

  async function show() {
    if (open || singing) return;
    building ??= build();
    setOpen(true);
    try {
      await building;
      sizeBook();
      render();
    } catch (err) {
      console.error('No se pudo cargar la novena:', err);
      hint.hidden = false;
      hint.textContent = 'No se pudo cargar la novena';
    }
  }

  // --- Zoom (para quien no ve bien): botones, Ctrl + rueda, pellizco y teclas + − 0 ---
  // (ax, ay) es el punto de la pantalla que se queda quieto; sin él, el centro del visor
  function setZoom(z, ax, ay) {
    z = Math.min(zoomMax(), Math.max(1, Math.round(z * 100) / 100));
    if (!data || z === zoom) return;
    const v = visor.getBoundingClientRect();
    ax ??= v.left + v.width / 2;
    ay ??= v.top + v.height / 2;
    const before = escena.getBoundingClientRect();
    const fx = (ax - before.left) / before.width, fy = (ay - before.top) / before.height;
    zoom = z;
    root.classList.toggle('rv-zoom', zoom > 1);
    sizeBook();
    window.dispatchEvent(new Event('resize')); // StPageFlip vuelve a medir el libro
    const after = escena.getBoundingClientRect();
    visor.scrollLeft += after.left + fx * after.width - ax;
    visor.scrollTop += after.top + fy * after.height - ay;
    if (zoom >= ZOOM.hd) loadHd();
    renderZoom();
  }

  function renderZoom() {
    zoomVal.textContent = `${Math.round(zoom * 100)} %`;
    zoomOut.disabled = zoom <= 1;
    zoomIn.disabled = zoom >= zoomMax();
  }

  // Páginas en alta resolución (Assets/novena/hd): se cambian cuando ya cargaron, sin parpadeo
  function loadHd() {
    if (hdLoaded) return;
    hdLoaded = true;
    for (const img of bookEl.querySelectorAll('.rv-pagina img')) {
      const hd = new Image();
      hd.onload = () => (img.src = hd.src);
      hd.src = img.src.replace(BASE, BASE + 'hd/');
    }
  }

  // Con zoom, deja lo resaltado (la estrofa o el título) en el centro del visor
  function showHighlight() {
    if (zoom <= 1) return;
    const marks = [...bookEl.querySelectorAll('.rv-resalte.on')].filter((m) => m.getBoundingClientRect().width > 0);
    const m = (marks.find((x) => x.dataset.k !== undefined) ?? marks[0])?.getBoundingClientRect();
    if (!m) return;
    const v = visor.getBoundingClientRect();
    visor.scrollBy({ left: m.left + m.width / 2 - (v.left + v.width / 2), top: m.top - v.top - 24, behavior: 'smooth' });
  }

  function zoomStep(dir) {
    const levels = [1, 1.5, 2, 2.5, 3, 4, 5].filter((s) => s <= zoomMax());
    const z = dir > 0 ? levels.find((s) => s > zoom + 0.01) ?? zoomMax() : [...levels].reverse().find((s) => s < zoom - 0.01) ?? 1;
    setZoom(z);
    showHighlight();
  }

  // Con zoom, arrastrar mueve la página (no la pasa); con dos dedos se acerca o aleja
  let drag = null, pinch = null;
  visor.addEventListener('mousedown', (e) => {
    if (zoom <= 1 || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, l: visor.scrollLeft, t: visor.scrollTop };
    visor.classList.add('rv-arrastrando');
  }, true);
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    visor.scrollLeft = drag.l - (e.clientX - drag.x);
    visor.scrollTop = drag.t - (e.clientY - drag.y);
  });
  window.addEventListener('mouseup', () => {
    drag = null;
    visor.classList.remove('rv-arrastrando');
  });
  const touchInfo = (e) => {
    const [a, b] = e.touches;
    return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  };
  // Mientras se pellizca el libro solo se escala con CSS (fluido); al soltar se rearma al tamaño nuevo
  function vistaPellizco(now) {
    const z = Math.min(zoomMax(), Math.max(1, pinch.zoom * (now.d / pinch.d)));
    pinch.z = z;
    pinch.now = now;
    bookEl.style.transform = `translate(${now.x - pinch.x}px, ${now.y - pinch.y}px) scale(${z / pinch.zoom})`;
  }
  function terminarPellizco() {
    const { z, now, x, y } = pinch;
    pinch = null;
    bookEl.style.transform = bookEl.style.transformOrigin = '';
    if (z === undefined) return;
    setZoom(z, x, y);
    visor.scrollLeft -= now.x - x;
    visor.scrollTop -= now.y - y;
  }
  // Doble toque: acerca donde se tocó; si ya está acercado, vuelve al tamaño normal
  let toque = null, ultimoToque = null;
  function dobleToque(x, y) {
    if (zoom > 1) setZoom(1);
    else setZoom(ZOOM.dobleToque, x, y);
  }
  visor.addEventListener('touchstart', (e) => {
    if (e.touches.length >= 2) {
      const r = bookEl.getBoundingClientRect();
      pinch = { ...touchInfo(e), zoom };
      bookEl.style.transformOrigin = `${pinch.x - r.left}px ${pinch.y - r.top}px`;
      drag = toque = null;
    } else {
      const t = e.touches[0];
      toque = { x: t.clientX, y: t.clientY, t: performance.now() };
      if (zoom > 1) drag = { x: t.clientX, y: t.clientY, l: visor.scrollLeft, t: visor.scrollTop };
    }
    if (zoom > 1 || pinch) e.stopPropagation();
  }, { capture: true, passive: true });
  visor.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (toque && Math.hypot(t.clientX - toque.x, t.clientY - toque.y) > 10) toque = null; // ya no es un toque
    if (pinch && e.touches.length >= 2) {
      vistaPellizco(touchInfo(e));
    } else if (drag) {
      visor.scrollLeft = drag.l - (t.clientX - drag.x);
      visor.scrollTop = drag.t - (t.clientY - drag.y);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true, passive: false });
  visor.addEventListener('touchend', (e) => {
    const wasZooming = zoom > 1 || pinch;
    if (pinch && e.touches.length < 2) terminarPellizco();
    if (!e.touches.length) drag = null;
    if (toque && !e.touches.length && performance.now() - toque.t < 300) {
      const a = ultimoToque;
      if (a && toque.t - a.t < ZOOM.dobleToqueMs && Math.hypot(toque.x - a.x, toque.y - a.y) < 40) {
        dobleToque(toque.x, toque.y);
        ultimoToque = toque = null;
        e.preventDefault(); // que no llegue como clic (ni pase la página)
        e.stopPropagation();
        return;
      }
      ultimoToque = toque;
    }
    toque = null;
    if (wasZooming) e.stopPropagation();
  }, { capture: true, passive: false });
  visor.addEventListener('touchcancel', () => {
    if (pinch) terminarPellizco();
    drag = toque = null;
  }, true);
  visor.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return; // la rueda sola desplaza la página con zoom
    e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
  }, { passive: false });
  zoomIn.addEventListener('click', () => zoomStep(1));
  zoomOut.addEventListener('click', () => zoomStep(-1));
  $('rv-zoom-val').addEventListener('click', () => setZoom(1));
  renderZoom();

  // --- Controles ---
  daySelect.addEventListener('change', () => {
    dia = +daySelect.value;
    setMainLabel();
    if (pageFlip && sec()?.id === 'consideracion') flipTo(sectionPage(paso));
    save();
    render();
  });
  prevBtn.addEventListener('click', () => !singing && pageFlip?.flipPrev());

  // Reiniciar: vuelve al principio de la novena de hoy (pide un segundo click para no borrar el avance sin querer)
  const resetBtn = $('rv-reiniciar');
  const resetLabel = resetBtn.querySelector('span');
  let resetArmado = null;
  function desarmarReset() {
    clearTimeout(resetArmado);
    resetArmado = null;
    resetBtn.classList.remove('armado');
    resetLabel.textContent = 'Reiniciar';
  }
  resetBtn.addEventListener('click', () => {
    if (singing || !pageFlip) return;
    if (!resetArmado) {
      resetBtn.classList.add('armado');
      resetLabel.textContent = '¿Seguro? Click otra vez';
      resetArmado = setTimeout(desarmarReset, 3000);
      return;
    }
    desarmarReset();
    paso = -1;
    current = -1;
    save();
    pageFlip.flip(0);
    render();
  });
  nextBtn.addEventListener('click', next);
  $('rv-cerrar').addEventListener('click', () => setOpen(false));
  root.addEventListener('click', (e) => e.target === root && setOpen(false));
  // Ventana con la oración (Padre Nuestro, Ave María, Gloria al Padre)
  const rezo = $('rv-rezo');
  const rezoTexto = $('rv-rezo-texto');
  const rezoAbierto = () => !rezo.hidden;
  function verOracion(id) {
    const o = ORACIONES[id];
    if (!o) return;
    $('rv-rezo-titulo').textContent = o.titulo;
    rezoTexto.replaceChildren(...o.partes.map(([quien, texto]) => {
      const p = document.createElement('p');
      p.className = quien;
      const q = document.createElement('span');
      q.className = 'quien';
      q.textContent = quien === 'todos' ? 'Todos' : 'Quien dirige';
      p.append(q);
      texto.split('\n').forEach((linea, i) => p.append(...(i ? [document.createElement('br')] : []), linea));
      return p;
    }));
    rezo.hidden = false;
    $('rv-rezo-cerrar').focus();
  }
  const cerrarOracion = () => (rezo.hidden = true);
  for (const b of document.querySelectorAll('#rv-oraciones button')) b.addEventListener('click', () => verOracion(b.dataset.oracion));
  $('rv-rezo-cerrar').addEventListener('click', cerrarOracion);
  rezo.addEventListener('click', (e) => e.target === rezo && cerrarOracion());

  document.addEventListener('keydown', (e) => {
    if (!open || !pageFlip || e.target === daySelect) return;
    if (rezoAbierto()) { // con la oración abierta, las teclas no mueven el libro
      if (e.key === 'Escape') cerrarOracion();
      return;
    }
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') pageFlip.flipPrev();
    else if (e.key === '+' || e.key === '=') zoomStep(1);
    else if (e.key === '-' || e.key === '_') zoomStep(-1);
    else if (e.key === '0') setZoom(1);
  });
  window.addEventListener('resize', sizeBook);
  // Ctrl + rueda sobre la revista (fuera del libro) tampoco acerca toda la página web
  root.addEventListener('wheel', (e) => (e.ctrlKey || e.metaKey) && e.preventDefault(), { passive: false });

  return { open: show, close: () => setOpen(false), isOpen: () => open, isSinging: () => singing };
}
