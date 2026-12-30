/**
 * Cliente del Apps Script.
 *
 * Dos operaciones separadas a propósito:
 *   - guardarVisitas: upsert del árbol (ligero, se manda seguido).
 *   - subirEvidencia: un archivo por petición. Las evidencias pueden subirse días después
 *     de registrar la actividad, y meterlas en el mismo POST haría payloads enormes que
 *     fallan con mala señal.
 */

import {
    leerVisitas, guardarVisitas as persistirVisitas, guardarCatalogo, leerCatalogo,
    leerArchivo, borrarArchivo, todasLasActividades,
    leerEstrategias, guardarEstrategias as persistirEstrategias, fusionarEstrategiasEquipo,
    leerPendientes, guardarPendientes as persistirPendientes, fusionarPendientesEquipo
} from './storage.js';
import { normalizarZona, fechaDocumentoFaltante } from './catalogos.js';
import { nombreParaEvidencia } from './evidencias.js';
import { ordenarEs } from './orden.js';
import { eventosPendientes, marcarSincronizados } from './eventos.js';
import {
    comentariosPendientes, marcarSincronizados as marcarComentarios, fusionarComentariosRemotos
} from './comentarios.js';
import {
    pendientesDeSubir as revisionesPendientes, marcarSincronizadas as marcarRevisiones
} from './revisiones.js';
import { postear, leerCatalogos } from '../src/services/google/appsScript';
import { rpc, rpcEstricto } from '../src/services/supabase/rpc';
import { subirEvidenciaAStorage } from '../src/services/supabase/evidencias';
import {
    tieneAccesoCalendar, intentarReconexionCalendar, sincronizarEventoVisita, borrarEventoVisita
} from './googleCalendar.js';
import { CLIENT_ID as CALENDAR_CLIENT_ID, sesionActual } from './auth.js';
import { simulacionActiva } from './simulacion.js';

import { guardarCache, leerCache } from './cacheLocal.js';

// ---------- catálogos ----------

const CLAVE_CATALOGO_DESCARGADO = 'pdt:catalogo-descargado';

/**
 * ¿El catálogo local se bajó hace menos de `maxEdadMs`? Bajarlo es lo más caro de la app
 * (Apps Script abre ~15 hojas y responde ~1 MB) y antes se repetía en CADA sincronización, cada
 * vuelta a primer plano y cada aviso de realtime — que llega a todos los dispositivos a la vez
 * con cada guardado. Con esto se baja al arrancar y luego a lo más cada `maxEdadMs`; quien
 * necesite lo último (Administración tras guardar) llama a `descargarCatalogo()` directo.
 */
export function catalogoEsFresco(maxEdadMs) {
    try {
        const t = Number(localStorage.getItem(CLAVE_CATALOGO_DESCARGADO));
        return Boolean(leerCatalogo()) && pendientesDelServidor.length === 0 && t > 0 && Date.now() - t < maxEdadMs;
    } catch {
        return false;
    }
}

/** Secciones que, vacías, dejan sin poder generar una visita: nunca pisan una copia que sí tenía datos. */
const SECCIONES_ESENCIALES = [
    'clientes', 'clientes_zona', 'clientes_grupo', 'ejecutivos', 'sectores', 'materiales',
    'grupos_articulo', 'educadores', 'tipos_actividad'
];

const vacio = (v) => !v || (typeof v === 'object' && Object.keys(v).length === 0);

/** Lo nuevo sobre lo que ya había: lo que no llegó (o llegó vacío siendo esencial) se conserva. */
export function fusionarCatalogo(previo, nuevo) {
    const salida = { ...previo, ...nuevo };
    for (const seccion of SECCIONES_ESENCIALES) {
        if (vacio(nuevo[seccion]) && !vacio(previo?.[seccion])) salida[seccion] = previo[seccion];
    }
    delete salida.faltantes;
    return salida;
}

let pendientesDelServidor = [];
let descargaEnVuelo = null;
let ultimoError = '';

export function estadoCatalogo() {
    return { cargando: Boolean(descargaEnVuelo), error: ultimoError, faltantes: [...pendientesDelServidor] };
}

function avisarCatalogo(nombre, detail) {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(nombre, { detail }));
}

/**
 * Baja el catálogo y lo guarda. `fresco` (por defecto) salta la caché del servidor; la bajada
 * automática pasa `false`. Dos peticiones automáticas simultáneas comparten una sola descarga.
 */
export function descargarCatalogo({ fresco = true } = {}) {
    if (descargaEnVuelo && !fresco) return descargaEnVuelo;
    const tarea = bajarCatalogo(fresco);
    descargaEnVuelo = tarea;
    avisarCatalogo('pdt:catalogo-estado');
    const terminar = () => {
        if (descargaEnVuelo === tarea) descargaEnVuelo = null;
        avisarCatalogo('pdt:catalogo-estado');
    };
    tarea.then(terminar, terminar);
    return tarea;
}

async function bajarCatalogo(fresco) {
    try {
        const datos = await leerCatalogos({ fresco });
        // Un error del servidor llega con HTTP 200: guardarlo borraría clientes y sectores.
        if (!datos || typeof datos !== 'object' || datos.status === 'error') {
            throw new Error(datos?.message || 'El servidor no devolvió el catálogo.');
        }
        const previo = leerCatalogo();
        const nuevo = fusionarCatalogo(previo, ordenarClientes(normalizarZonasDelCatalogo(datos)));
        const cambio = JSON.stringify(previo) !== JSON.stringify(nuevo);
        pendientesDelServidor = Array.isArray(datos.faltantes) ? datos.faltantes : [];
        ultimoError = '';
        if (cambio) {
            guardarCatalogo(nuevo);
            guardarCache(CACHE_COMPARTIDA, 'catalogo', nuevo);
        }
        try { localStorage.setItem(CLAVE_CATALOGO_DESCARGADO, String(Date.now())); } catch { /* sin cuota: solo se pierde la marca */ }
        if (cambio) avisarCatalogo('pdt:catalogo-actualizado', { primera: !previo });
        return datos;
    } catch (err) {
        ultimoError = err?.message || 'No se pudo descargar el catálogo.';
        throw err;
    }
}

/** El catálogo es igual para todos: su respaldo no depende de la cuenta. */
const CACHE_COMPARTIDA = 'catalogo-compartido';

/** Sin catálogo en localStorage (se liberó por falta de espacio), se recupera el respaldo. */
export async function restaurarCatalogo() {
    if (leerCatalogo()) return false;
    const respaldo = await leerCache(CACHE_COMPARTIDA, 'catalogo');
    if (!respaldo || leerCatalogo()) return false;
    guardarCatalogo(respaldo);
    avisarCatalogo('pdt:catalogo-actualizado', { primera: true });
    return true;
}

/**
 * "Gpo. vendedores" en la hoja de Clientes y "Zona" en la hoja de Ejecutivos son la misma zona
 * escrita a mano en dos hojas distintas — "1", "01" y "001" conviven ahí sin que nadie lo note
 * hasta que dejan de emparejar. Se normaliza aquí, en el único punto donde el catálogo crudo de
 * Apps Script entra a la app, para que `zonaDeCliente`/`ejecutivoDeZona`/`zonasDelCatalogo`
 * (catalogos.js) trabajen siempre sobre el mismo formato de 3 dígitos.
 */
/**
 * Los ~11.5k clientes se ordenan UNA vez, aquí al descargar, y no cada vez que se lee el
 * catálogo: `leerCatalogo()` vuelve a parsear el JSON en cada llamada y esta lista se consulta en
 * cada tecla del buscador de clientes.
 */
function ordenarClientes(datos) {
    if (!Array.isArray(datos?.clientes)) return datos;
    return { ...datos, clientes: ordenarEs(datos.clientes) };
}

function normalizarZonasDelCatalogo(datos) {
    const clientesZona = datos?.clientes_zona;
    const ejecutivos = datos?.ejecutivos;
    if (!clientesZona && !ejecutivos) return datos;

    const normalizado = { ...datos };
    if (clientesZona && typeof clientesZona === 'object') {
        normalizado.clientes_zona = Object.fromEntries(
            Object.entries(clientesZona).map(([cliente, zona]) => [cliente, normalizarZona(zona)])
        );
    }
    if (ejecutivos && typeof ejecutivos === 'object') {
        normalizado.ejecutivos = Object.fromEntries(
            Object.entries(ejecutivos).map(([zona, ejecutivo]) => [normalizarZona(zona), ejecutivo])
        );
    }
    return normalizado;
}

// ---------- visitas ----------

/**
 * Quita las actividades sin sello de guardado.
 *
 * Un borrador vive en el teléfono para no perderse, pero no es un hecho todavía: subirlo
 * escribiría en la hoja una fila a medio llenar que después habría que distinguir de las
 * reales, y que cambiaría sola en el siguiente sync. La visita sí sube —su check-in y sus
 * sectores ya ocurrieron—; solo se recorta lo que aún se está capturando.
 */
function soloGuardadas(visita) {
    // `huella_subida` es solo local (ver `huellaDeSubida`): no es parte de lo que la visita afirma.
    const { huella_subida, ...resto } = visita;
    return {
        ...resto,
        sectores: (visita.sectores || []).map(s => ({
            ...s,
            actividades: (s.actividades || []).filter(a => a.guardada)
        }))
    };
}

/**
 * Huella de lo que de verdad llega al servidor de una visita: lo mismo que `soloGuardadas`, sin
 * las banderas de sincronización. Sirve para saber si un cambio local SÍ cambia algo allá.
 *
 * Capturar una actividad (un borrador) vuelve a marcar la visita como "por sincronizar" con cada
 * tecla, aunque el borrador nunca se sube. Sin esto, cada ciclo "subía" la visita idéntica y
 * avisaba "1 visita sincronizada" mientras la persona aún estaba escribiendo — y sin haber
 * registrado nada.
 */
function huellaDeSubida(visita) {
    const { sincronizado, ...resto } = soloGuardadas(visita);
    return JSON.stringify(resto);
}

/**
 * Supabase es el almacenamiento PRINCIPAL de visitas: esto llama directo a
 * `pdt_visitas_guardar_sesion` (RPC con la clave anónima, identidad resuelta dentro de
 * Postgres a partir del `sesion_token`), sin pasar por Apps Script. Apps Script sigue
 * escribiendo Sheets, pero como una exportación diaria desde la cola que esta misma función
 * de Postgres llena — ya no está en el camino de subir un check-in.
 *
 * En "ver como" no se escribe: quien está simulando un rol no debe poder guardar como si
 * fuera esa persona. `postear()` tenía esta misma regla (bloqueaba todo lo que no empezara
 * con "leer"); al saltarnos `postear()` para hablar directo con Supabase, la regla hay que
 * repetirla aquí a mano.
 */
// Mandar 200 visitas pendientes (un dispositivo que estuvo semanas sin señal) en un solo POST
// arriesga un payload que tarda o que un timeout de red tira entero — y entonces NINGUNA sube,
// aunque 190 de ellas no tuvieran nada raro. En lotes, una visita problemática en un lote no
// bloquea a los demás: cada lote se sube y se marca por separado.
const LOTE_VISITAS = 25;

// Varios lotes en vuelo a la vez, no uno detrás de otro: alguien con cientos de visitas
// pendientes (semanas sin señal) esperaba antes N/25 round-trips seguidos. 4 a la vez recorta
// eso a una cuarta parte sin mandar todo de golpe (Supabase sigue viendo tráfico acotado).
const CONCURRENCIA_LOTES = 4;

/** Corre `tareas` (funciones sin argumentos que devuelven una promesa) con a lo más `limite` en vuelo. */
async function conLimiteDeConcurrencia(tareas, limite) {
    const enVuelo = new Set();
    for (const tarea of tareas) {
        const promesa = tarea().finally(() => enVuelo.delete(promesa));
        enVuelo.add(promesa);
        if (enVuelo.size >= limite) await Promise.race(enVuelo);
    }
    await Promise.all(enVuelo);
}

export async function sincronizarVisitas() {
    if (simulacionActiva()) return { enviadas: 0 };

    // Un borrador no se envía: la visita no existe hasta que alguien presiona Guardar visita,
    // y subirla crearía en la hoja una cita que nadie confirmó.
    const porSincronizar = leerVisitas().filter(v => !v.sincronizado && !v.borrador);

    // Las que solo cambiaron en lo que NO se sube (un borrador de actividad) ya están al día en el
    // servidor: se marcan sin red ni aviso.
    const yaAlDia = new Set(porSincronizar
        .filter(v => v.huella_subida && v.huella_subida === huellaDeSubida(v))
        .map(v => v.id));
    if (yaAlDia.size > 0) {
        const visitas = leerVisitas();
        visitas.forEach(v => { if (yaAlDia.has(v.id)) v.sincronizado = true; });
        persistirVisitas(visitas);
    }

    const pendientes = porSincronizar.filter(v => !yaAlDia.has(v.id));
    if (pendientes.length === 0) return { enviadas: 0 };

    // Huella de lo que de verdad se mandó, tomada ANTES de cualquier `await` — para TODOS los
    // lotes de una vez, no uno a la vez: si alguien edita una visita del lote 3 mientras el
    // lote 1 está en vuelo, esa edición no debe marcarse sincronizada solo por compartir id.
    // Comparar contra la huella (no contra el objeto en memoria, que ya pudo mutar) es lo que
    // distingue "llegó" de "coincide por casualidad".
    const huellas = new Map(pendientes.map(v => [v.id, JSON.stringify(soloGuardadas(v))]));
    const huellasDeSubida = new Map(pendientes.map(v => [v.id, huellaDeSubida(v)]));

    let enviadas = 0;
    let primerError = null;

    const lotes = [];
    for (let i = 0; i < pendientes.length; i += LOTE_VISITAS) {
        lotes.push(pendientes.slice(i, i + LOTE_VISITAS));
    }

    // Cada tarea hace su único `await` (la RPC) y LUEGO lee-muta-persiste de un tirón, sin
    // ningún otro `await` en medio — en JS eso corre atómico frente al resto de las tareas en
    // vuelo, así que dos lotes concurrentes nunca se pisan el `leerVisitas()`/`persistirVisitas()`
    // el uno al otro aunque compartan el mismo array en disco.
    await conLimiteDeConcurrencia(lotes.map(lote => async () => {
        try {
            // `rpcEstricto`, no `rpc`: si Supabase no confirma, hay que ENTERARSE (dejar
            // `sincronizado = false` para reintentar), no seguir como si nada.
            await rpcEstricto('pdt_visitas_guardar_sesion', {
                p_sesion_token: sesionActual()?.sesion_token || '',
                p_visitas: lote.map(soloGuardadas)
            });

            const idsDelLote = new Set(lote.map(v => v.id));
            const visitas = leerVisitas();
            visitas.forEach(v => {
                if (!idsDelLote.has(v.id)) return;
                if (huellas.get(v.id) === JSON.stringify(soloGuardadas(v))) {
                    v.sincronizado = true;
                    v.huella_subida = huellasDeSubida.get(v.id);
                    enviadas++;
                }
            });
            persistirVisitas(visitas);
        } catch (err) {
            console.error(`No se pudo sincronizar un lote de ${lote.length} visita(s):`, err);
            primerError = primerError || err;
            // Se sigue con el siguiente lote: lo que ya subió en lotes previos queda marcado
            // (persistido arriba), y lo que falte se reintenta en el próximo ciclo igual que
            // antes de trocear esto.
        }
    }), CONCURRENCIA_LOTES);

    // Se relanza al final, no por lote: los lotes que sí llegaron ya quedaron marcados en
    // disco antes de este `throw`, así que `sincronizarTodo` se entera del fallo (cuenta
    // "visitas" como etapa fallida, dispara el backoff) sin perder el progreso ya hecho.
    if (primerError) throw primerError;

    return { enviadas, espejo: true };
}

// ---------- evidencias ----------

/**
 * Sube el archivo local de una actividad a Supabase Storage (binario directo, URL firmada) y lo
 * registra. Drive es solo la copia de respaldo: Apps Script la hace desde la cola de export.
 *
 * La ruta es fija por actividad, así que un reintento tras un corte SOBRESCRIBE el mismo objeto
 * — antes, cortar la subida a Apps Script y reintentar dejaba archivos duplicados en Drive.
 */
export async function subirEvidencia(idActividad) {
    const blob = await leerArchivo(idActividad);
    if (!blob) {
        // No es un fallo de red: este dispositivo simplemente no tiene el archivo (la evidencia se
        // adjuntó en otro dispositivo de la misma cuenta y esa visita se adoptó aquí).
        throw Object.assign(new Error(`Sin archivo local para la actividad ${idActividad}`), { codigo: 'sin_archivo' });
    }

    const entrada = todasLasActividades().find(x => x.actividad.id === idActividad);
    if (!entrada) throw new Error(`Actividad ${idActividad} no encontrada`);

    // Con la fecha del documento obligatoria y sin capturar, la evidencia espera: no es un fallo.
    if (fechaDocumentoFaltante(entrada.actividad)) {
        throw Object.assign(new Error('Falta la fecha del documento'), { codigo: 'falta_fecha' });
    }

    const token = sesionActual()?.sesion_token || '';
    // Se arma al subir: la fecha del documento pudo capturarse o corregirse después de adjuntar.
    const nombre = nombreParaEvidencia(idActividad, { type: entrada.actividad.evidencia?.mime || blob.type });

    const { ruta } = await subirEvidenciaAStorage(token, idActividad, nombre, blob);
    await rpcEstricto('pdt_evidencia_registrar_sesion', {
        p_sesion_token: token,
        p_id_actividad: idActividad,
        p_ruta: ruta,
        p_nombre: nombre,
        p_tipo: blob.type || 'application/octet-stream',
        p_tamano: blob.size
    });
    // `storage:` marca que el archivo vive en Supabase Storage, no en Drive (ver `urlEvidencia`).
    const resultado = { url: `storage:${ruta}` };

    const visitas = leerVisitas();
    for (const visita of visitas) {
        for (const sector of visita.sectores || []) {
            const act = (sector.actividades || []).find(a => a.id === idActividad);
            if (!act) continue;

            act.evidencia = {
                ...act.evidencia, estado: 'subida', url: resultado.url, nombre,
                // Ya no hay nada que reintentar: el error anterior (si lo hubo) no debe quedar.
                ultimo_error: undefined, intentos: undefined, ultimo_intento: undefined
            };
            // Se reenvía la visita para que la marca quede también en la fila de la actividad.
            visita.sincronizado = false;
            persistirVisitas(visitas);
            await borrarArchivo(idActividad);
            return resultado;
        }
    }

    throw new Error(`No se pudo marcar la evidencia de ${idActividad}`);
}

// Unas pocas en paralelo: ya no hay un candado global que las ponga en fila (iban por Apps
// Script), pero tampoco conviene saturar una conexión móvil con todas a la vez.
const CONCURRENCIA_EVIDENCIAS = 3;

// ---- progreso visible de la subida ----
//
// Antes la subida era invisible: el chip solo decía "Enviando", los fallos se tragaban y nadie
// sabía si una foto estaba subiendo, esperando señal o rota. Este estado se anuncia con el evento
// `pdt:evidencia-progreso` para que el chip de la barra y la bandeja lo pinten sin sondear.
let progresoEvidencias = { enCurso: false, total: 0, hechas: 0, fallidas: 0, subiendo: [] };
// Evidencias 'local' cuyo archivo NO está en este dispositivo: no se pueden subir desde aquí y no
// son "cola de este dispositivo" ni un error — las subirá el dispositivo que las adjuntó.
const sinArchivoEnEsteDispositivo = new Set();

export function progresoSubidaEvidencias() {
    return { ...progresoEvidencias, subiendo: [...progresoEvidencias.subiendo] };
}

export function evidenciasSinArchivoLocal() {
    return new Set(sinArchivoEnEsteDispositivo);
}

function anunciarProgresoEvidencias() {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('pdt:evidencia-progreso', { detail: progresoSubidaEvidencias() }));
}

/** Deja en la actividad por qué falló la última subida, SIN marcarla para reenviar a la nube. */
function anotarFalloDeEvidencia(entrada, mensaje) {
    actualizarVisitaLocal(entrada.visita.id, (v) => {
        for (const sector of v.sectores || []) {
            const act = (sector.actividades || []).find(a => a.id === entrada.actividad.id);
            if (!act) continue;
            act.evidencia = {
                ...act.evidencia,
                ultimo_error: mensaje,
                intentos: (act.evidencia?.intentos || 0) + 1,
                ultimo_intento: new Date().toISOString()
            };
            return;
        }
    });
}

/**
 * Sube todas las evidencias que estén en 'local'. Devuelve cuántas subieron y cuántas fallaron.
 *
 * Una sola corrida a la vez: con un ciclo cada 60 s y una subida que puede tardar más (tres
 * intentos por archivo), dos ciclos se encimaban y mandaban el mismo archivo dos veces.
 */
let subiendoEvidencias = null;

export function subirEvidenciasPendientes() {
    if (subiendoEvidencias) return subiendoEvidencias;
    subiendoEvidencias = correrSubidaDeEvidencias().finally(() => { subiendoEvidencias = null; });
    return subiendoEvidencias;
}

async function correrSubidaDeEvidencias() {
    // "Ver como" es de solo lectura: `postear()` lo bloqueaba solo, pero esto ya no pasa por ahí.
    if (simulacionActiva()) return { subidas: 0, fallidas: 0 };

    // Las que esperan la fecha del documento no se intentan: no son cola de red, son un dato que
    // falta (y se avisa en "Avisos").
    const locales = todasLasActividades()
        .filter(({ actividad }) => actividad.evidencia?.estado === 'local' && !fechaDocumentoFaltante(actividad));

    let subidas = 0;
    let fallidas = 0;

    progresoEvidencias = { enCurso: true, total: locales.length, hechas: 0, fallidas: 0, subiendo: [] };
    anunciarProgresoEvidencias();

    // Cada tarea hace su único tramo de `await`s propio (postear + borrarArchivo) sobre SU
    // actividad; el único estado compartido (`visitas` en disco) se lee-muta-persiste de un
    // tirón dentro de `subirEvidencia`, así que subir varias a la vez no se pisa entre sí —
    // ver el comentario en `conLimiteDeConcurrencia`.
    try {
        await conLimiteDeConcurrencia(locales.map((entrada) => async () => {
            const id = entrada.actividad.id;
            progresoEvidencias.subiendo.push(id);
            anunciarProgresoEvidencias();
            try {
                await subirEvidencia(id);
                sinArchivoEnEsteDispositivo.delete(id);
                subidas++;
            } catch (err) {
                if (err?.codigo === 'sin_archivo') {
                    sinArchivoEnEsteDispositivo.add(id);
                } else if (err?.codigo === 'falta_fecha') {
                    // la fecha se capturó/quitó entre medio: no es un fallo
                } else {
                    console.error(`Falló la evidencia ${id}:`, err);
                    fallidas++;
                    progresoEvidencias.fallidas++;
                    anotarFalloDeEvidencia(entrada, err?.message || String(err));
                }
            } finally {
                progresoEvidencias.hechas++;
                progresoEvidencias.subiendo = progresoEvidencias.subiendo.filter(x => x !== id);
                anunciarProgresoEvidencias();
            }
        }), CONCURRENCIA_EVIDENCIAS);
    } finally {
        progresoEvidencias = { ...progresoEvidencias, enCurso: false, subiendo: [] };
        anunciarProgresoEvidencias();
    }

    return { subidas, fallidas };
}

// ---------- estrategias ----------
//
// Es una referencia COMPARTIDA por todo el equipo, no un registro personal: no se recorta por
// alcance ni por dueño. Se sube lo que cambió localmente y se releen todas, para que lo que
// otro educador o gerente acaba de escribir aparezca sin esperar a que alguien reagende algo.
//
// Vive en Supabase (`pdt_estrategias`/`pdt_estrategia_etapas`), llamado DIRECTO con la clave
// anónima — mismo patrón que `sincronizarVisitas`: la identidad se resuelve dentro de Postgres
// a partir del token de sesión, sin pasar por Apps Script. `productos` ya es un arreglo nativo
// en Supabase (jsonb), a diferencia de la celda de texto que exigía la hoja de Sheets — no
// hace falta convertir nada al cruzar.

export async function sincronizarEstrategias() {
    const pendientes = leerEstrategias().filter(e => !e.sincronizado);
    if (pendientes.length === 0) return { enviadas: 0 };

    // Misma huella que `sincronizarVisitas`: una edición que llega mientras la RPC está en
    // vuelo no debe quedar marcada como sincronizada solo por compartir id.
    const huellas = new Map(pendientes.map(e => [e.id, JSON.stringify(e)]));

    await rpcEstricto('pdt_estrategias_guardar_sesion', {
        p_sesion_token: sesionActual()?.sesion_token || '',
        p_estrategias: pendientes
    });

    const estrategias = leerEstrategias();
    estrategias.forEach(e => {
        if (huellas.has(e.id) && JSON.stringify(e) === huellas.get(e.id)) {
            e.sincronizado = true;
            // La nota de bitácora ya la registró el servidor: no debe reenviarse en el próximo guardado.
            delete e.nota_evento;
        }
    });
    persistirEstrategias(estrategias);

    return { enviadas: pendientes.length };
}

/**
 * Trae la lista completa del equipo (con su línea de tiempo de etapas) y la funde con la
 * local. Nunca lanza: es contexto de planeación, no un bloqueo — si falla, se sigue trabajando
 * con lo que ya había.
 */
export async function descargarEstrategiasEquipo() {
    if (!navigator.onLine) return { estrategias: leerEstrategias() };

    try {
        const remotas = await rpcEstricto('pdt_estrategias_leer_sesion', {
            p_sesion_token: sesionActual()?.sesion_token || ''
        });
        fusionarEstrategiasEquipo(Array.isArray(remotas) ? remotas : []);
        return { estrategias: leerEstrategias() };
    } catch (err) {
        console.error('No se pudieron leer las estrategias del equipo:', err);
        return { estrategias: leerEstrategias() };
    }
}

// ---------- pendientes ----------
//
// A diferencia de Estrategias, un Pendiente SÍ tiene alcance por jerarquía —nace de una visita
// de alguien en concreto—, así que la descarga trae "mi equipo", no el catálogo completo. Se
// sube por lotes (crear y marcar resuelto/reabrir son la misma operación del lado del
// servidor), lo que deja crear un pendiente en el checkout y resolverlo después sin depender de
// la red en ninguno de los dos momentos.

export async function sincronizarPendientes() {
    const pendientes = leerPendientes().filter(p => !p.sincronizado);
    if (pendientes.length === 0) return { enviadas: 0 };

    const huellas = new Map(pendientes.map(p => [p.id, JSON.stringify(p)]));

    await rpcEstricto('pdt_pendientes_guardar_sesion', {
        p_sesion_token: sesionActual()?.sesion_token || '',
        p_pendientes: pendientes
    });

    const lista = leerPendientes();
    lista.forEach(p => {
        if (huellas.has(p.id) && JSON.stringify(p) === huellas.get(p.id)) p.sincronizado = true;
    });
    persistirPendientes(lista);

    return { enviadas: pendientes.length };
}

/**
 * Trae los pendientes de mi equipo y los funde con los locales. Nunca lanza: es una lista de
 * apoyo, no un bloqueo — si falla, se sigue trabajando con lo que ya había.
 */
export async function descargarPendientesEquipo() {
    if (!navigator.onLine) return { pendientes: leerPendientes() };

    try {
        const remotos = await rpcEstricto('pdt_pendientes_equipo_sesion', {
            p_sesion_token: sesionActual()?.sesion_token || ''
        });
        fusionarPendientesEquipo(Array.isArray(remotos) ? remotos : []);
        return { pendientes: leerPendientes() };
    } catch (err) {
        console.error('No se pudieron leer los pendientes del equipo:', err);
        return { pendientes: leerPendientes() };
    }
}

// ---------- espejo de lectura ----------

/**
 * Visitas del equipo, traídas del espejo.
 *
 * Pasa por Apps Script y no directo a Supabase porque la PWA solo tiene la clave anónima,
 * que es pública: con ella cualquiera podría pedir las visitas de cualquier correo. Apps
 * Script ya verifica el id_token de Google, así que ahí el correo sí es de fiar.
 *
 * Devuelve [] en vez de lanzar: el equipo es información adicional. Que no llegue no puede
 * romper la pantalla de quien está capturando lo suyo.
 */
// Ventana por defecto de la bajada del espejo: 60 días atrás y 90 adelante. Antes se pedía
// sin rango, con solo un `limite: 2000` como tope duro — en un equipo activo eso hace la
// bajada más lenta de lo necesario y, peor, puede recortar justo lo más reciente si el tope
// se alcanza con historial viejo. Acotar por fecha es más rápido y no pierde lo actual.
const DIAS_ATRAS_DEFECTO = 60;
const DIAS_ADELANTE_DEFECTO = 90;

function ventanaPorDefecto() {
    const hoy = new Date();
    const desde = new Date(hoy); desde.setDate(desde.getDate() - DIAS_ATRAS_DEFECTO);
    const hasta = new Date(hoy); hasta.setDate(hasta.getDate() + DIAS_ADELANTE_DEFECTO);
    const iso = (d) => d.toISOString().slice(0, 10);
    return { desde: iso(desde), hasta: iso(hasta) };
}

/**
 * Bajada directa de Supabase (`pdt_visitas_equipo_sesion`), sin pasar por Apps Script — el
 * mismo salto que se quitó en `sincronizarVisitas`. `rpc`, no `rpcEstricto`: un Supabase
 * caído no debe dejar sin nada a quien solo quiere seguir viendo lo que ya tenía localmente.
 */
export async function descargarVisitasEquipo({ desde = null, hasta = null, limite = 2000 } = {}) {
    if (!navigator.onLine) return { visitas: [], espejo: false };
    if (!desde && !hasta) ({ desde, hasta } = ventanaPorDefecto());

    const visitas = await rpc('pdt_visitas_equipo_sesion', {
        p_sesion_token: sesionActual()?.sesion_token || '',
        p_desde: desde,
        p_hasta: hasta,
        p_limite: limite
    });

    return {
        visitas: Array.isArray(visitas) ? visitas : [],
        espejo: Array.isArray(visitas)
    };
}

/**
 * Flujos y revisiones que este usuario puede ver. Vuelve vacío si el espejo no responde.
 *
 * Directo a Supabase con el token de sesión (`pdt_revisiones_leer_sesion`): pasar por Apps Script
 * añadía ~3.5-4 s a cada ciclo de 60 s. Si la llamada directa falla —o la sesión es de las viejas
 * de Google, sin `sesion_token`— se cae a Apps Script, que hace lo mismo por otro camino.
 */
export async function descargarRevisiones() {
    if (!navigator.onLine) return { flujos: [], revisiones: [], espejo: false };

    const token = sesionActual()?.sesion_token;
    if (token) {
        const directo = await rpc('pdt_revisiones_leer_sesion', { p_sesion_token: token });
        if (directo && typeof directo === 'object') {
            return {
                flujos: Array.isArray(directo.flujos) ? directo.flujos : [],
                revisiones: Array.isArray(directo.revisiones) ? directo.revisiones : [],
                espejo: true
            };
        }
    }

    try {
        const r = await postear({ action: 'leerRevisiones' });
        return {
            flujos: Array.isArray(r?.flujos) ? r.flujos : [],
            revisiones: Array.isArray(r?.revisiones) ? r.revisiones : [],
            espejo: r?.espejo === true
        };
    } catch (err) {
        console.error('No se pudieron leer las revisiones:', err);
        return { flujos: [], revisiones: [], espejo: false };
    }
}

// ---------- avisos al educador ----------

/**
 * Los avisos abiertos de la persona con sesión: lo que un revisor le rechazó o le pidió corregir.
 * Directo a Supabase con el token de sesión (como las visitas del equipo): pasar por Apps Script
 * tardaba más que el tiempo límite. Vuelve vacío en vez de lanzar: un aviso que no llega no debe
 * romper nada de lo que la persona está haciendo.
 */
export async function descargarAvisos() {
    if (!navigator.onLine) return { avisos: [], espejo: false };

    try {
        const avisos = await rpcEstricto('pdt_avisos_mios_sesion', {
            p_sesion_token: sesionActual()?.sesion_token || '',
            p_solo_abiertos: true,
            p_limite: 100
        });
        return { avisos: Array.isArray(avisos) ? avisos : [], espejo: true };
    } catch (err) {
        console.error('No se pudieron leer los avisos:', err);
        return { avisos: [], espejo: false };
    }
}

/** Marca avisos como 'leido' o 'resuelto'. El servidor solo toca los de quien tiene la sesión. */
export async function marcarAvisos(ids, accion) {
    if (!ids?.length || !navigator.onLine || simulacionActiva()) return false;

    try {
        await rpcEstricto('pdt_avisos_marcar_sesion', {
            p_sesion_token: sesionActual()?.sesion_token || '',
            p_ids: ids,
            p_accion: accion
        });
        return true;
    } catch (err) {
        console.error('No se pudo marcar el aviso:', err);
        return false;
    }
}

// ---------- administración ----------

/** Reemplaza los catálogos compartidos. Requiere ser admin: el servidor lo vuelve a revisar. */
export async function guardarCatalogosAdmin(cambios) {
    return postear({ action: 'guardarCatalogosAdmin', ...cambios });
}

// ---------- roles, capacidades y usuarios ----------

/**
 * Roles, catálogo de capacidades y usuarios, en una sola ida. Requiere ser admin: el servidor
 * lo vuelve a revisar (`Codigo.gs: leerRBAC`) antes de tocar Supabase.
 */
export async function leerRBAC() {
    return postear({ action: 'leerRBAC' });
}

/**
 * Guarda roles y borra los que se pidieron borrar.
 * Carga: { roles: [...], eliminar: ["clave"] }.
 */
export async function guardarRoles(cambios) {
    return postear({ action: 'guardarRoles', ...cambios });
}

/**
 * Guarda usuarios —con su conjunto de roles— y la jerarquía de quién ve a quién.
 * Carga: { usuarios: [...], jerarquia: [...] }.
 */
export async function guardarUsuarios(cambios) {
    return postear({ action: 'guardarUsuarios', ...cambios });
}

// ---------- territorios ----------

/** Titulares de zona + coberturas vigentes. Requiere ser admin: el servidor lo vuelve a revisar. */
export async function leerTerritorios() {
    return postear({ action: 'leerTerritorios' });
}

/**
 * Asigna/quita titulares y agrega/quita coberturas.
 * Carga: { asignar: [{zona, educador_correo}], quitar_zona: ["001"],
 *          agregar_cobertura: [{zona, educador_correo, desde, hasta, motivo}],
 *          quitar_cobertura: ["uuid"] }.
 */
export async function guardarTerritorios(cambios) {
    return postear({ action: 'guardarTerritorios', ...cambios });
}

// ---------- flujos de revisión ----------

/** Todos los flujos de revisión, activos e inactivos, con su conteo de uso. */
export async function leerFlujos() {
    return postear({ action: 'leerFlujos' });
}

/**
 * Guarda flujos de revisión y borra los que se pidieron borrar.
 * Carga: { flujos: [...], eliminar: ["clave"] }.
 */
export async function guardarFlujos(cambios) {
    return postear({ action: 'guardarFlujos', ...cambios });
}

// ---------- catálogos de Estrategia (tipos y etapas) ----------

/** Ambos catálogos completos (activos e inactivos, con conteo de uso), para Administración. */
export async function leerCatalogosEstrategiaAdmin() {
    return postear({ action: 'leerCatalogosEstrategiaAdmin' });
}

/** Carga: { tipos: [...], eliminar: ["clave"] }. */
export async function guardarEstrategiaTipos(cambios) {
    return postear({ action: 'guardarEstrategiaTipos', ...cambios });
}

/** Carga: { etapas: [...], eliminar: ["clave"] }. */
export async function guardarEtapas(cambios) {
    return postear({ action: 'guardarEtapas', ...cambios });
}

// ---------- reporte de actividades ----------

/**
 * Peso % por sector/actividad, desglose mensual y a qué jefe se le atribuye cada fila EN LA
 * FECHA de esa actividad (no el organigrama de hoy). `filtros`: { desde, hasta, sector,
 * actividad, educador }, todos opcionales.
 */
export async function leerReporteActividades(filtros = {}) {
    return postear({ action: 'leerReporteActividades', ...filtros });
}

/** Detalle por sector y artículo, para verlo en tabla y descargarlo. `filtros`: { desde, hasta }. */
export async function leerDetalleActividades(filtros = {}) {
    return postear({ action: 'leerDetalleActividades', ...filtros });
}

/** Qué Sector puede ver cada gerente en el reporte de Actividades. Requiere ser admin. */
export async function leerGerenteSector() {
    return postear({ action: 'leerGerenteSector' });
}

/**
 * Histórico pre-AppSheet, solo lectura. `correo` solo tiene efecto si quien pide es admin
 * (si no, el servidor ya lo acota a lo propio sin importar lo que se mande aquí).
 */
export async function leerHistoricoActividades(correo) {
    return postear({ action: 'leerHistoricoActividades', correo: correo || null });
}

export async function leerHistoricoPlanTrabajo(correo) {
    return postear({ action: 'leerHistoricoPlanTrabajo', correo: correo || null });
}

/** Carga: { gerentes: [{gerente_correo, sectores: ["GASAS", ...]}] }. Reemplazo por gerente. */
export async function guardarGerenteSector(cambios) {
    return postear({ action: 'guardarGerenteSector', ...cambios });
}

// ---------- eventos ----------

/** Bitácora de negocio. Va al final: referencia visitas y no bloquea nada si falla. */
export async function sincronizarEventos() {
    const pendientes = eventosPendientes();
    if (pendientes.length === 0) return { enviados: 0 };

    // Supabase primero, directo con el token de sesión (como visitas): Sheets se pone al día
    // solo, desde `pdt_export_entidades`. Si la RPC falla lanza y no se marca sincronizado —
    // se reintenta en el siguiente ciclo.
    await rpcEstricto('pdt_eventos_guardar_sesion', {
        p_sesion_token: sesionActual()?.sesion_token || '',
        p_eventos: pendientes
    });
    marcarSincronizados(pendientes.map(e => e.id));
    return { enviados: pendientes.length, espejo: true };
}

/**
 * Bitácora de comentarios. Van al final, junto con los eventos: referencian visitas que ya
 * subieron y ninguno de los dos bloquea la captura si falla.
 */
export async function sincronizarComentarios() {
    const pendientes = comentariosPendientes();
    if (pendientes.length === 0) return { enviados: 0 };

    await rpcEstricto('pdt_comentarios_guardar_sesion', {
        p_sesion_token: sesionActual()?.sesion_token || '',
        p_comentarios: pendientes
    });
    marcarComentarios(pendientes.map(c => c.id));
    return { enviados: pendientes.length, espejo: true };
}

/**
 * Baja los comentarios de las visitas indicadas (los de otras personas incluidos) y los fusiona
 * con los locales. `rpc`, no `rpcEstricto`: que no lleguen no debe romper la pantalla. Devuelve
 * true si trajo algo nuevo, para que quien llama repinte.
 */
export async function descargarComentarios(idsVisita) {
    if (!navigator.onLine || !Array.isArray(idsVisita) || idsVisita.length === 0) return false;
    const token = sesionActual()?.sesion_token;
    if (!token) return false;

    const remotos = await rpc('pdt_comentarios_de_visitas_sesion', {
        p_sesion_token: token,
        p_ids_visita: [...new Set(idsVisita)].slice(0, 1000)
    });
    return fusionarComentariosRemotos(remotos);
}

/**
 * Revisiones pendientes de subir. Un revisor sin señal sigue trabajando; su bandeja se pone
 * al corriente cuando vuelva la conexión.
 */
export async function sincronizarRevisiones() {
    const pendientes = revisionesPendientes();
    if (pendientes.length === 0) return { enviadas: 0 };

    await rpcEstricto('pdt_revisiones_guardar_sesion', {
        p_sesion_token: sesionActual()?.sesion_token || '',
        p_revisiones: pendientes
    });
    // `marcarRevisiones` BORRA de la cola: solo se llama si la RPC no lanzó, porque ahí no
    // queda ningún flag de "pendiente" que reintentar.
    marcarRevisiones(pendientes.map(r => r.id));
    return { enviadas: pendientes.length, espejo: true };
}

// ---------- Google Calendar ----------

/**
 * Reconcilia las visitas de la app con sus eventos espejo en Google Calendar — la red de
 * seguridad que hace que un registro cargado en la app SIEMPRE termine en Calendar, sin
 * depender de que el usuario haya estado conectado justo en el instante en que guardó (los 4
 * puntos donde `reflejarEnCalendar` se llama en caliente son best-effort; esto es lo que
 * repara lo que ellos se perdieron).
 *
 * Sale barata y sin tocar la red si Calendar no está conectado en este dispositivo NI se
 * pudo reconectar en silencio — el caso normal es que sí: el consentimiento se pidió al
 * iniciar sesión (`js/app.js`), así que la mayoría de las veces solo hace falta renovar el
 * token sin que nadie tenga que abrir Calendario o Mi Día para lograrlo.
 */
export async function sincronizarCalendar() {
    if (!tieneAccesoCalendar()) {
        await intentarReconexionCalendar(CALENDAR_CLIENT_ID, sesionActual()?.correo);
    }
    if (!tieneAccesoCalendar()) return { revisadas: 0 };

    const visitas = leerVisitas();
    let creados = 0;
    let borrados = 0;
    let fallidos = 0;

    const necesitanEvento = visitas.filter(v =>
        !v.borrador && v.estado !== 'cancelada' && v.dia && v.hora_inicio && v.hora_fin
        && (!v.calendar_event_id || v.calendar_pendiente)
    );
    const necesitanBorrado = visitas.filter(v => v.estado === 'cancelada' && v.calendar_event_id);

    for (const visita of necesitanEvento) {
        try {
            const eraNuevo = !visita.calendar_event_id;
            const id = await sincronizarEventoVisita(visita);
            if (id) {
                // Un id RECIÉN estrenado sí tiene que subir al espejo (otro dispositivo lo
                // necesita para no duplicar el evento); reconfirmar el mismo id que ya
                // conocía este dispositivo no cambió nada que el backend necesite reenviar.
                actualizarVisitaLocal(visita.id, v => {
                    v.calendar_event_id = id;
                    delete v.calendar_pendiente;
                }, { marcarSucio: eraNuevo });
                creados++;
            }
        } catch (err) {
            console.error(`No se pudo reflejar la visita ${visita.id} en Calendar:`, err);
            fallidos++;
        }
    }

    for (const visita of necesitanBorrado) {
        try {
            await borrarEventoVisita(visita.calendar_event_id);
            actualizarVisitaLocal(visita.id, v => { v.calendar_event_id = null; });
            borrados++;
        } catch (err) {
            console.error(`No se pudo borrar de Calendar el evento de ${visita.id}:`, err);
            fallidos++;
        }
    }

    return { revisadas: necesitanEvento.length + necesitanBorrado.length, creados, borrados, fallidos };
}

/**
 * Sube lo que este dispositivo acaba de leer de SU PROPIO Google Calendar
 * (`listarCompromisos()`), para que alguien a cargo pueda verlo sin que su token necesite leer
 * el calendario de nadie más — ver `20260813_pdt_calendar_compromisos.sql`. Mejor esfuerzo,
 * igual que el resto de los espejos: si falla, lo único que pasa es que el gerente ve esto un
 * poco más tarde, nunca bloquea nada de lo que el educador está haciendo.
 */
// Lo último que se subió y cuándo. El calendario se vuelve a leer cada vez que la pantalla se
// refresca (cada minuto y tras cada sync); subir lo MISMO cada vez solo saturaba al servidor.
let ultimaSubidaCompromisos = { huella: '', cuando: 0 };
const REPETIR_SUBIDA_MS = 10 * 60000;
const MAX_DESCRIPCION = 500;

export async function subirCompromisosCalendar(compromisos, desdeISO, hastaISO) {
    if (!navigator.onLine) return { espejo: false };
    if (simulacionActiva()) return { espejo: false };

    const lista = compromisos.map(c => ({
        id: c.id, titulo: c.titulo, inicio: c.inicio, fin: c.fin,
        todoElDia: c.todoElDia, ubicacion: c.ubicacion,
        // Recortada: una descripción larga (invitaciones con agenda completa) inflaba el envío
        // y el espejo solo necesita saber de qué trata.
        descripcion: String(c.descripcion || '').slice(0, MAX_DESCRIPCION), url: c.url
    }));

    const huella = JSON.stringify([lista, desdeISO, hastaISO]);
    const reciente = Date.now() - ultimaSubidaCompromisos.cuando < REPETIR_SUBIDA_MS;
    if (huella === ultimaSubidaCompromisos.huella && reciente) return { espejo: true };

    try {
        // Directo a Supabase con el token de sesión (como la lectura del equipo): pasar por Apps
        // Script esperaba el candado global y su arranque en frío, y agotaba el tiempo.
        await rpcEstricto('pdt_calendar_compromisos_guardar_sesion', {
            p_sesion_token: sesionActual()?.sesion_token || '',
            p_compromisos: lista,
            p_desde: desdeISO,
            p_hasta: hastaISO
        });
        ultimaSubidaCompromisos = { huella, cuando: Date.now() };
        return { espejo: true };
    } catch (err) {
        console.error('No se pudieron subir los compromisos de Calendar:', err);
        return { espejo: false };
    }
}

/**
 * Compromisos de Calendar que el EQUIPO ya subió (no los propios: esos se leen en vivo con
 * `listarCompromisos()`). Vuelve vacío en vez de lanzar, mismo criterio que
 * `descargarVisitasEquipo`: es información adicional, que no llegue no puede romper la
 * pantalla de quien está viendo su agenda.
 */
export async function descargarCompromisosCalendarEquipo(desdeISO, hastaISO) {
    if (!navigator.onLine) return { compromisos: [], espejo: false };
    try {
        // Directo a Supabase con el token de sesión (como estrategias/pendientes): pasar por
        // Apps Script tardaba más que el tiempo límite y devolvía 404 del eco de Google.
        const compromisos = await rpcEstricto('pdt_calendar_compromisos_equipo_sesion', {
            p_sesion_token: sesionActual()?.sesion_token || '',
            p_desde: desdeISO,
            p_hasta: hastaISO
        });
        return {
            compromisos: Array.isArray(compromisos) ? compromisos : [],
            espejo: true
        };
    } catch (err) {
        console.error('No se pudieron leer los compromisos de Calendar del equipo:', err);
        return { compromisos: [], espejo: false };
    }
}

/**
 * Igual que `storage.actualizarVisita`, pero sin marcar `sincronizado = false` POR DEFECTO: el
 * id del evento y la bandera `calendar_pendiente` son metadatos locales de Calendar, no un
 * cambio de contenido que el backend necesite reenviar en cuanto se sepa. La única excepción
 * es `marcarSucio: true` — cuando el id que se acaba de guardar es nuevo de verdad (recién
 * creado por el reconciliador), y sin subirlo al espejo un segundo dispositivo no tiene forma
 * de saber que el evento ya existe y termina creando uno duplicado.
 */
function actualizarVisitaLocal(id, mutador, { marcarSucio = false } = {}) {
    const visitas = leerVisitas();
    const visita = visitas.find(v => v.id === id);
    if (!visita) return;
    mutador(visita);
    if (marcarSucio) visita.sincronizado = false;
    persistirVisitas(visitas);
}

/**
 * Orden importante: primero las filas, luego los archivos, y al final se reenvían las URLs.
 * Cada etapa corre en su propio `try/catch`: antes, si `sincronizarVisitas` fallaba, ninguna
 * de las siguientes (evidencias, Calendar, eventos, comentarios, revisiones, estrategias) se
 * intentaba siquiera — una sola cola caída dejaba a TODAS las demás sin subir ese ciclo.
 */
export async function sincronizarTodo() {
    const errores = {};
    const etapa = async (nombre, fn, valorPorDefecto) => {
        try {
            return await fn();
        } catch (err) {
            console.error(`Falló la etapa "${nombre}" de sincronizarTodo:`, err);
            errores[nombre] = err.message || String(err);
            return valorPorDefecto;
        }
    };

    const visitas = await etapa('visitas', sincronizarVisitas, { enviadas: 0 });

    // Lo demás no depende entre sí: antes iba todo en fila, y una subida de evidencias lenta (o
    // las llamadas a Calendar, una por visita) retrasaba eventos, comentarios, revisiones y
    // estrategias. Cada etapa sigue atrapando SU error. Todo lo que toca las visitas en disco lo
    // hace leyendo-mutando-persistiendo de un tirón, así que correr juntas no se pisa.
    const [evidencias, calendar, eventos, comentarios, revisiones, estrategias, pendientes] = await Promise.all([
        (async () => {
            const r = await etapa('evidencias', subirEvidenciasPendientes, { subidas: 0, fallidas: 0 });
            if (r.subidas > 0) await etapa('visitas-tras-evidencias', sincronizarVisitas, { enviadas: 0 });
            return r;
        })(),
        etapa('calendar', sincronizarCalendar, { revisadas: 0 }),
        etapa('eventos', sincronizarEventos, { enviados: 0 }),
        etapa('comentarios', sincronizarComentarios, { enviados: 0 }),
        etapa('revisiones', sincronizarRevisiones, { enviadas: 0 }),
        etapa('estrategias', sincronizarEstrategias, { enviadas: 0 }),
        etapa('pendientes', sincronizarPendientes, { enviadas: 0 })
    ]);

    // Las evidencias que fallan se atrapan una por una (para no frenar a las demás), así que
    // `etapa()` nunca las ve: sin esto el chip no se ponía en rojo y no había reintento con espera.
    if (evidencias.fallidas > 0) {
        errores.evidencias = `${evidencias.fallidas} evidencia(s) no se pudieron subir`;
    }

    // `sincronizarCalendar` atrapa el error de CADA visita por separado —a propósito, para que
    // una sola falle sin frenar a las demás— así que nunca lanza y `etapa()` nunca la ve
    // fallida, aunque las 30 visitas de alguien hayan fallado las 30. Sin esto, un problema de
    // fondo (API de Calendar sin habilitar, scope faltante, token sin permisos) queda invisible
    // para siempre: ni el chip de sync se pone en rojo, ni el toast de "algunas partes no se
    // sincronizaron" aparece — solo queda un `console.error` por visita que nadie ve.
    if (calendar.fallidos > 0 && calendar.creados === 0 && calendar.borrados === 0) {
        errores.calendar = `${calendar.fallidos} visita(s) no se pudieron reflejar en Google Calendar`;
    }

    const resultado = { visitas, evidencias, calendar, eventos, comentarios, revisiones, estrategias, pendientes };
    if (Object.keys(errores).length > 0) resultado.errores = errores;
    return resultado;
}
