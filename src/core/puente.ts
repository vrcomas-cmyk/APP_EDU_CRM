/**
 * Puente hacia los módulos vanilla que todavía no se han portado.
 *
 * Existe solo mientras dure la migración. Su trabajo es contener el `any`: `js/*.js` no está
 * anotado, así que sin este archivo cada componente importaría funciones sin tipo y el `any`
 * se derramaría por toda la capa nueva — que es exactamente cómo se pierde la ventaja de
 * haber migrado a TypeScript.
 *
 * Cuando un módulo de `js/` se porte a `src/`, se borra su bloque de aquí y los componentes
 * pasan a importarlo directo. Este archivo debe ENCOGER con cada iteración; si crece, la
 * migración se está estancando.
 */

import * as _estado from '../../js/estado.js';
import * as _catalogos from '../../js/catalogos.js';
import * as _orden from '../../js/orden.js';
import * as _visita from '../../js/visita.js';
import * as _fechas from '../../js/fechas.js';
import * as _geo from '../../js/geo.js';
import * as _auth from '../../js/auth.js';
import * as _eventos from '../../js/eventos.js';

import type {
    Visita, Sector, Actividad, Marca, Sesion, SaludVisita, EstadoSector, ModoCampo,
    IndicadoresEducador, Revision, ResultadoRevision, FlujoRevision, Perfil,
    PendienteRevision, CriterioRevision, SolicitudEliminacion, Comentario, CampoConfigurable, Catalogo, BorradorCatalogo,
    ResultadoFlujo, RolAdmin, CapacidadAdmin, UsuarioAdmin, FlujoAdmin, Estrategia, CatalogoFicha,
    Pendiente, GerenteSector, ReporteActividades, FilaDetalleActividad, FiltroReporteActividades,
    FilaHistoricoActividad, FilaHistoricoPlanTrabajo, TemaPersonalizado,
    CampoFormulario, IdFormulario, ReglasCaptura, AvisoRevision, Desenlace
} from './tipos';

// ---------- estado (salud, ciclo de vida, tiempo) ----------

export const ESTADOS = _estado.ESTADOS as Record<string, string>;

export const saludDe = _estado.saludDe as (v: Visita) => SaludVisita;
export const estadoDe = _estado.estadoDe as (v: Visita) => string;
export const detalleEstado = _estado.detalleEstado as (v: Visita) => string;
export const duracionTexto = _estado.duracionTexto as (v: Visita) => string;
export const permanenciaTexto = _estado.permanenciaTexto as (v: Visita) => string | null;
export const tieneCheckIn = _estado.tieneCheckIn as (v: Visita) => boolean;
export const tieneCheckOut = _estado.tieneCheckOut as (v: Visita) => boolean;
export const estaGuardada = _estado.estaGuardada as (a: Actividad) => boolean;
export const estadoSector = _estado.estadoSector as (v: Visita, s: Sector) => EstadoSector;
/** Actividades que aplican a este sector — incluye las de "Subir Actividad" registradas en
 *  otro sector pero marcadas también aquí (`Actividad.sectores_ids`). */
export const actividadesDeSector = _estado.actividadesDeSector as (v: Visita, s: Sector) => Actividad[];
export const etiquetaSector = _estado.etiquetaSector as (e: string) => string;
export const esVisitaCliente = _estado.esVisitaCliente as (v: Visita) => boolean;
export const esVisitaAdministrativa = _estado.esVisitaAdministrativa as (v: Visita) => boolean;
export const muestraCheck = _estado.muestraCheck as (v: Visita) => boolean;
export const etiquetaTipoVisita = _estado.etiquetaTipoVisita as (v: Visita) => string | null;
export const etiquetaVisita = _estado.etiquetaVisita as (v: Visita) => string;
/** Lo que falta respaldar con evidencia, de toda la app: [{ visita, sector, actividad }]. */
export const deudaGlobal = _estado.deudaGlobal as () => Array<{ visita: Visita; sector: Sector; actividad: Actividad }>;
export const buscarSolapes = _estado.buscarSolapes as (
    visitas: Visita[], candidata: Visita, ignorarId?: string | null
) => Visita[];
export const visitaAbiertaDe = _estado.visitaAbiertaDe as (
    visitas: Visita[], correo: string | undefined, ignorarId?: string | null
) => Visita | null;

// ---------- orden ----------

/** Comparador alfabético en español con números como números: el de TODOS los menús. */
export const compararEs = _orden.compararEs as (a: unknown, b: unknown) => number;
export const ordenarEs = _orden.ordenarEs as <T>(lista: Iterable<T>, clave?: (x: T) => unknown) => T[];

// ---------- catálogos ----------

export const requiereEvidencia = _catalogos.requiereEvidencia as (a: Actividad) => boolean;

export const MODOS = _catalogos.MODOS as Record<string, ModoCampo>;
export const configuracionCampos = _catalogos.configuracionCampos as (
    tipo?: string
) => Record<string, ModoCampo>;
export const campoVisible = _catalogos.campoVisible as (tipo: string | undefined, campo: string) => boolean;
export const campoEditable = _catalogos.campoEditable as (tipo: string | undefined, campo: string) => boolean;
export const camposExtra = _catalogos.camposExtra as (tipo?: string) => string[];
export const tiposActividad = _catalogos.tiposActividad as () => Array<{ nombre: string }>;
export const areas = _catalogos.areas as () => string[];
export const tiposEvidencia = _catalogos.tiposEvidencia as () => string[];
export const unidades = _catalogos.unidades as () => string[];
export const sectores = _catalogos.sectores as () => string[];
export const origenes = _catalogos.origenes as () => string[];
export const temas = _catalogos.temas as () => TemaPersonalizado[];
/** "Descr. Grupo de Art." de "Materiales", deduplicado — misma fuente y mecanismo que `sectores`. */
export const gruposArticulo = _catalogos.gruposArticulo as () => string[];
/** Grupos de artículo que de verdad se trabajan en ESE sector. Sin sector, el catálogo completo. */
export const gruposDeSector = _catalogos.gruposDeSector as (sector?: string) => string[];
/** Nombres de los tipos de estrategia activos (Recuperación, Conversión, …) — administrable. */
export const tiposEstrategia = _catalogos.tiposEstrategia as () => string[];
/** La ayuda ("qué significa") de un tipo de estrategia, para mostrarla junto al select. */
export const descripcionTipoEstrategia = _catalogos.descripcionTipoEstrategia as (nombre: string) => string;
/** Las dos formas de terminar una estrategia (Finalizar / Cerrar), con su descripción. */
export const DESENLACES = _catalogos.DESENLACES as Record<Desenlace, {
    etiqueta: string; participio: string; descripcion: string; pregunta: string;
}>;
/** Nombres de las etapas activas (Presentación, Capacitación, …) — administrable. */
export const etapasEstrategia = _catalogos.etapasEstrategia as () => string[];

/** Una fila del catálogo de materiales — no confundir con `Material` (el que ya se eligió y
 *  quedó en una actividad, con cantidad/unidad/origen). Este es solo lo que hay para elegir. */
export interface MaterialCatalogo {
    material: string;
    sector: string;
    grupo_articulo?: string;
}
/** Materiales de un sector (o de varios, sin repetir), ordenados. */
export const materialesDe = _catalogos.materialesDe as (sector: string | string[]) => MaterialCatalogo[];
/** Buscador fuzzy (palabras sueltas, cualquier orden) dentro de los materiales de un sector. */
export const buscarMateriales = _catalogos.buscarMateriales as (
    sector: string | string[], consulta: string, limite?: number, grupo?: string
) => MaterialCatalogo[];
/** Estatus de estrategia (Pendiente, En curso, …). */
export const estatusEstrategia = _catalogos.estatusEstrategia as () => string[];
/** "Grupo Cliente" del cliente (hoja Clientes). Vacío si no hay dato. */
export const grupoDeCliente = _catalogos.grupoDeCliente as (cliente: string) => string;
/** Grupos de cliente distintos, para filtros. */
export const gruposDeCliente = _catalogos.gruposDeCliente as () => string[];

/** "1"/"01"/"001" → "001": mismo formato de 3 dígitos en toda la app. */
export const normalizarZona = _catalogos.normalizarZona as (zona: string) => string;
/** Zona del cliente (Clientes → "Gpo. vendedores"). Vacío si el cliente no está en el catálogo. */
export const zonaDeCliente = _catalogos.zonaDeCliente as (cliente: string) => string;
/** Ejecutivo que reporta esa zona (Ejecutivos: Zona → Ejecutivo). */
export const ejecutivoDeZona = _catalogos.ejecutivoDeZona as (zona: string) => string;
/** Todos los clientes del catálogo, sin recortar por territorio. */
export const clientesDelCatalogo = _catalogos.clientesDelCatalogo as () => string[];
/** Todas las zonas que existen entre los clientes descargados — el universo asignable. */
export const zonasDelCatalogo = _catalogos.zonasDelCatalogo as () => string[];
/** Solo los clientes de MIS zonas (titular + cobertura vigente). Sin zona asignada, el
 *  catálogo completo — ver el porqué en `js/catalogos.js`. */
export const clientesEnMisZonas = _catalogos.clientesEnMisZonas as () => string[];
/** Zonas que puedo operar hoy (titular + cobertura vigente). */
export const misZonas = _permisos.misZonas as () => string[];

export const ETIQUETAS_MODO = _catalogos.ETIQUETAS_MODO as Record<string, string>;
/**
 * Los campos capturables de una actividad. Es la ÚNICA fuente de qué se puede configurar:
 * Administración se dibuja recorriéndola y el formulario de captura también.
 */
export const CAMPOS_ACTIVIDAD = _catalogos.CAMPOS_ACTIVIDAD as CampoConfigurable[];
export const IDS_CAMPOS = _catalogos.IDS_CAMPOS as string[];
/** Los modos que el administrador puede elegir para un campo de la actividad. */
export const modosPermitidos = _catalogos.modosPermitidos as (campo?: CampoConfigurable) => ModoCampo[];
/** Reglas ajustables del origen del material (dígitos mínimos de un folio, caracteres mínimos de un texto). */
export const reglasCaptura = _catalogos.reglasCaptura as () => ReglasCaptura;
/** Qué le falta a un origen escrito, o '' si está bien. */
export const problemaDeOrigen = _catalogos.problemaDeOrigen as (valor: string, reglas?: ReglasCaptura) => string;
/** A esta actividad le falta la fecha del documento (obligatoria, con archivo ya adjunto): la evidencia espera. */
export const fechaDocumentoFaltante = _catalogos.fechaDocumentoFaltante as (a: Actividad) => boolean;
/** ¿La fecha del documento se pide al subir la evidencia (evidencia obligatoria) y no en el formulario? */
export const fechaDocumentoEnEvidencia = _catalogos.fechaDocumentoEnEvidencia as (tipo?: string) => boolean;
/** El resultado de un seguimiento "obligatorio después" que todavía no se captura. */
export const resultadoPendiente = _catalogos.resultadoPendiente as (a: Actividad) => boolean;

/** Visita, sector y estrategia: una configuración de campos por formulario. */
export const FORMULARIOS = _catalogos.FORMULARIOS as Record<IdFormulario, {
    etiqueta: string; campos: CampoFormulario[];
}>;
export const modosDeFormulario = _catalogos.modosDeFormulario as (campo: CampoFormulario) => ModoCampo[];
export const configuracionFormulario = _catalogos.configuracionFormulario as (
    formulario: IdFormulario
) => Record<string, ModoCampo>;
export const modoEnFormulario = _catalogos.modoEnFormulario as (
    formulario: IdFormulario, campo: string
) => ModoCampo;
/** ¿Bloquea el guardado si falta? Solo `obligatorio`. */
export const esRequeridoEn = _catalogos.esRequeridoEn as (formulario: IdFormulario, campo: string) => boolean;
export const esVisibleEn = _catalogos.esVisibleEn as (formulario: IdFormulario, campo: string) => boolean;
/** Todos los sectores que existen en Materiales, escondidos incluidos. */
export const sectoresDelCatalogo = _catalogos.sectoresDelCatalogo as () => string[];

import { leerCatalogo as _leerCatalogo } from '../../js/storage.js';
export const leerCatalogo = _leerCatalogo as () => Catalogo | null;

import * as _sync from '../../js/sync.js';

/** Marca avisos como 'leido' o 'resuelto' en el servidor (solo los de quien tiene la sesión). */
export const marcarAvisos = _sync.marcarAvisos as (ids: string[], accion: 'leido' | 'resuelto') => Promise<boolean>;

/** Avance de la subida automática de fotos (también se anuncia con `pdt:evidencia-progreso`). */
export const progresoSubidaEvidencias = _sync.progresoSubidaEvidencias as () => {
    enCurso: boolean; total: number; hechas: number; fallidas: number; subiendo: string[];
};
/** Evidencias 'local' cuyo archivo no está en este dispositivo (se subirán desde el que las adjuntó). */
export const evidenciasSinArchivoLocal = _sync.evidenciasSinArchivoLocal as () => Set<string>;
export const guardarCatalogosAdmin = _sync.guardarCatalogosAdmin as (
    cambios: BorradorCatalogo
) => Promise<unknown>;
export const descargarCatalogo = _sync.descargarCatalogo as () => Promise<unknown>;
export const estadoCatalogo = _sync.estadoCatalogo as () => { cargando: boolean; error: string; faltantes: string[] };

/** Roles, catálogo de capacidades y usuarios, en una sola ida. Ver `js/sync.js: leerRBAC`. */
export const leerRBAC = _sync.leerRBAC as () => Promise<{
    roles: RolAdmin[];
    capacidades: CapacidadAdmin[];
    usuarios: UsuarioAdmin[];
}>;

/** Guarda roles y borra los que se pidieron borrar. */
export const guardarRoles = _sync.guardarRoles as (cambios: {
    roles: Array<{
        clave: string; nombre: string; descripcion: string | null; orden: number;
        activo: boolean; hereda_de: string | null; capacidades: string[];
    }>;
    eliminar: string[];
}) => Promise<unknown>;

/** Guarda usuarios —con su conjunto de roles— y la jerarquía de quién ve a quién. */
export const guardarUsuarios = _sync.guardarUsuarios as (cambios: {
    usuarios: Array<{ correo: string; nombre: string | null; activo: boolean; roles: string[] }>;
    jerarquia: Array<{ jefe: string; subordinados: string[] }>;
}) => Promise<unknown>;

/** Todos los flujos de revisión (activos e inactivos), con su conteo de uso. Ver `js/sync.js: leerFlujos`. */
export const leerFlujosAdmin = _sync.leerFlujos as () => Promise<{ flujos: FlujoAdmin[] }>;

/** Guarda flujos de revisión y borra los que se pidieron borrar. */
export const guardarFlujosAdmin = _sync.guardarFlujos as (cambios: {
    flujos: Array<{
        clave: string; nombre: string; descripcion: string | null;
        ambito: 'visita' | 'actividad'; permiso: string; activo: boolean; orden: number;
        resultados: ResultadoFlujo[] | null;
    }>;
    eliminar: string[];
}) => Promise<unknown>;

/** Ambos catálogos de Estrategia completos (activos e inactivos, con conteo de uso). */
export const leerCatalogosEstrategiaAdmin = _sync.leerCatalogosEstrategiaAdmin as () => Promise<{
    tipos: CatalogoFicha[]; etapas: CatalogoFicha[];
}>;

/** Guarda tipos de estrategia y borra los que se pidieron borrar. */
export const guardarEstrategiaTiposAdmin = _sync.guardarEstrategiaTipos as (cambios: {
    tipos: Array<{ clave: string; nombre: string; descripcion: string | null; activo: boolean; orden: number }>;
    eliminar: string[];
}) => Promise<unknown>;

/** Guarda etapas y borra las que se pidieron borrar. */
export const guardarEtapasAdmin = _sync.guardarEtapas as (cambios: {
    etapas: Array<{ clave: string; nombre: string; descripcion: string | null; activo: boolean; orden: number }>;
    eliminar: string[];
}) => Promise<unknown>;

/** Titulares de zona + coberturas vigentes + excepciones de cliente. Ver `js/sync.js: leerTerritorios`. */
export const leerTerritorios = _sync.leerTerritorios as () => Promise<{
    titulares: Array<{ zona: string; educador_correo: string }>;
    coberturas: Array<{
        id: string; zona: string; educador_correo: string;
        desde: string; hasta: string | null; motivo: string | null; creado_por: string;
    }>;
    excepcionesCliente: Array<{
        id: string; cliente: string; educador_correo: string;
        desde: string; hasta: string | null; motivo: string | null; creado_por: string;
    }>;
}>;

/** Asigna/quita titulares de zona, agrega/quita coberturas y excepciones de cliente. */
export const guardarTerritorios = _sync.guardarTerritorios as (cambios: {
    asignar: Array<{ zona: string; educador_correo: string }>;
    quitar_zona: string[];
    agregar_cobertura: Array<{
        zona: string; educador_correo: string;
        desde: string | null; hasta: string | null; motivo: string | null;
    }>;
    quitar_cobertura: string[];
    agregar_excepcion_cliente: Array<{
        cliente: string; educador_correo: string;
        desde: string | null; hasta: string | null; motivo: string | null;
    }>;
    quitar_excepcion_cliente: string[];
}) => Promise<unknown>;

// ---------- reporte de actividades ----------

/** Peso % por sector/actividad, desglose mensual, atribuido al jefe de cada fecha. */
export const leerReporteActividades = _sync.leerReporteActividades as (
    filtros?: FiltroReporteActividades
) => Promise<{ status?: string; reporte: ReporteActividades | null; espejo: boolean; mensaje?: string }>;

/** Detalle por sector y artículo del reporte de actividades. */
export const leerDetalleActividades = _sync.leerDetalleActividades as (
    filtros?: { desde?: string; hasta?: string }
) => Promise<{ status?: string; filas?: FilaDetalleActividad[]; mensaje?: string }>;

/** Qué Sector puede ver cada gerente. Requiere ser admin: el servidor lo vuelve a revisar. */
export const leerGerenteSector = _sync.leerGerenteSector as () => Promise<
    { status?: string; message?: string; gerentes: GerenteSector[] }
>;

// ---------- histórico pre-AppSheet ----------

/** `correo` solo tiene efecto si quien pide es admin; el servidor lo vuelve a revisar. */
export const leerHistoricoActividades = _sync.leerHistoricoActividades as (
    correo?: string | null
) => Promise<{ status?: string; message?: string; filas: FilaHistoricoActividad[] }>;

export const leerHistoricoPlanTrabajo = _sync.leerHistoricoPlanTrabajo as (
    correo?: string | null
) => Promise<{ status?: string; message?: string; filas: FilaHistoricoPlanTrabajo[] }>;

/** Reemplazo completo por gerente. Carga: `{ gerentes: [{gerente_correo, sectores}] }`. */
export const guardarGerenteSector = _sync.guardarGerenteSector as (cambios: {
    gerentes: GerenteSector[];
}) => Promise<{ status?: string; message?: string }>;

export const describirDispositivo = _geo.describirDispositivo as () => string;

// ---------- acciones de negocio ----------

/**
 * Todas devuelven un resultado en vez de lanzar. Una acción que falla —sin GPS, sin cliente,
 * ya finalizada— es un caso normal aquí, no una excepción.
 */
export interface Resultado {
    ok: boolean;
    error?: string;
    visita?: Visita;
    ubicacion?: { error?: string; precision_m?: number };
    permanencia_min?: number | null;
}

export const iniciarVisita = _visita.iniciarVisita as (id: string) => Promise<Resultado>;
export const finalizarVisita = _visita.finalizarVisita as (id: string) => Promise<Resultado>;
export const cancelarVisita = _visita.cancelarVisita as (id: string, motivo: string) => Resultado;
export const reactivarVisita = _visita.reactivarVisita as (id: string) => Resultado;
export const reagendarVisita = _visita.reagendarVisita as (
    id: string,
    datos: { dia: string; hora_inicio: string; hora_fin: string; motivo: string }
) => Resultado;

export const puedeIniciar = _visita.puedeIniciar as (v: Visita) => boolean;
/** Motivo por el que no se pueden capturar actividades, o `null` si sí se puede. */
export const bloqueoParaActividades = _visita.bloqueoParaActividades as (v: Visita) => string | null;

// ---------- fechas, ubicación, sesión ----------

export const etiquetaDiaLarga = _fechas.etiquetaDiaLarga as (dia?: string) => string;
/** 'YYYY-MM-DD' (o cualquier cadena que empiece así) → 'DD/MM/YYYY'. Cadena vacía si no hay fecha. */
export const fechaCorta = _fechas.fechaCorta as (fecha?: string | null) => string;
export const fechaHoraCorta = _fechas.fechaHoraCorta as (instante?: string | Date | null) => string;
export const claveDia = _fechas.claveDia as (d: Date | string) => string;
export const claveHoy = _fechas.claveHoy as () => string;
export const desdeClave = _fechas.desdeClave as (clave: string) => Date;
export const sumarDias = _fechas.sumarDias as (d: Date, n: number) => Date;
export const sumarMeses = _fechas.sumarMeses as (d: Date, n: number) => Date;
export const diasDeSemana = _fechas.diasDeSemana as (d: Date) => string[];
export const diasDeCuadriculaMes = _fechas.diasDeCuadriculaMes as (d: Date) => string[];
export const etiquetaMes = _fechas.etiquetaMes as (d: Date) => string;
export const etiquetaRangoSemana = _fechas.etiquetaRangoSemana as (d: Date) => string;
export const inicialesDias = _fechas.inicialesDias as () => string[];
export const DIAS_ABREV = _fechas.DIAS_ABREV as string[];
export const hora = _fechas.hora as (h: string) => string;
/** Lunes de la semana que contiene a `fecha` (la semana laboral arranca en lunes). */
export const inicioSemana = _fechas.inicioSemana as (fecha: Date) => Date;

export const SALUD = _estado.SALUD as Record<string, string>;
export const duracionHoras = _estado.duracionHoras as (v: Visita) => number;
export const inicioDe = _estado.inicioDe as (v: Visita) => Date | null;
export const finDe = _estado.finDe as (v: Visita) => Date | null;
export const repartirEnColumnas = _estado.repartirEnColumnas as (
    visitas: Visita[]
) => Array<{ visita: Visita; columna: number; columnas: number }>;
export const describirUbicacion = _geo.describirUbicacion as (m: Marca) => string;
export const precisionDudosa = _geo.precisionDudosa as (u: unknown) => boolean;
export const sesionActual = _auth.sesionActual as () => Sesion | null;

export const registrar = _eventos.registrar as (
    tipo: string, visita: Visita, extra?: Record<string, unknown>
) => void;
export const TIPOS_EVENTO = _eventos.TIPOS as Record<string, string>;

// ---------- consulta e indicadores ----------

import * as _datos from '../../js/datos.js';
import * as _revisiones from '../../js/revisiones.js';
import * as _permisos from '../../js/permisos.js';

export interface Filtro {
    educador: string; ejecutivo: string; cliente: string; hospital: string; sector: string;
    tipo_actividad: string; estado: string; desde: string; hasta: string;
}

export interface Indicadores {
    visitas: number; programadas: number; en_proceso: number; finalizadas: number;
    canceladas: number; realizadas: number; pendientes: number;
    actividades: number; actividades_borrador: number;
    sectores: number; sectores_distintos: number;
    materiales: number; piezas: number;
    evidencias_pendientes: number; evidencias_subidas: number;
    reagendaciones: number; retrasos: number;
    minutos_efectivos: number; horas_efectivas: number; cumplimiento: number;
    /** Parte de `horas_efectivas` que NO es de cliente (administrativo/evento). No afecta
     *  `cumplimiento` —eso sigue siendo solo sobre visitas a cliente— pero sí se refleja aquí
     *  para que ese tiempo no quede invisible. */
    horas_no_cliente: number;
    por_educador: Record<string, number>; por_tipo: Record<string, number>;
    por_sector: Record<string, number>; por_cliente: Record<string, number>;
    por_dia: Record<string, number>;
}

export const consultarVisitas = _datos.consultarVisitas as (f?: Partial<Filtro>) => Visita[];
/**
 * ¿Bajaron las visitas del espejo remoto? Distingue "consultarVisitas() devolvió vacío
 * porque no hay nada" del "todavía no intentamos descargar el equipo": el dashboard usa
 * este flag para pintar "Cargando…" en vez de "Todavía nada" — no es lo mismo y un gerente
 * que abre la vista a los 3s de arrancar merece saber que falta, no que se le mintió.
 */
export const hayEquipoCargado = _datos.hayEquipoCargado as () => boolean;
export const aplicarFiltro = _datos.aplicarFiltro as (v: Visita[], f?: Partial<Filtro>) => Visita[];
export const calcularIndicadores = _datos.calcularIndicadores as (v: Visita[]) => Indicadores;
export const indicadoresPorEducador = _datos.indicadoresPorEducador as (
    v: Visita[]
) => IndicadoresEducador[];
export const opcionesDeFiltro = _datos.opcionesDeFiltro as (v?: Visita[]) => {
    educadores: string[]; ejecutivos: string[]; clientes: string[]; hospitales: string[];
    sectores: string[]; tipos: string[]; estados: string[];
};
export const filtroVacio = _datos.filtroVacio as () => Filtro;
export const top = _datos.top as (mapa: Record<string, number>, n?: number) => Array<[string, number]>;

/** Dónde vive el archivo de una evidencia, o `null` si no hay nada que mostrar todavía. */
export const urlEvidencia = _datos.urlEvidencia as (
    actividad: Actividad
) => { tipo: 'remota' | 'local' | 'storage'; url?: string; id?: string; mime: string } | null;

export const etiquetaEstado = _estado.etiquetaEstado as (e: string) => string;
export const ESTADOS_VISITA = _estado.ESTADOS as Record<string, string>;

export const revisionVigente = _revisiones.revisionVigente as (
    flujo: string, idAmbito: string
) => Revision | null;
export const RESULTADOS = _revisiones.RESULTADOS as Record<string, ResultadoRevision>;
export const flujosDisponibles = _revisiones.flujosDisponibles as () => FlujoRevision[];
export const conteoPendientes = _revisiones.conteoPendientes as (
    visitas?: Visita[]
) => { porFlujo: Record<string, number>; total: number };

/**
 * ¿Se intentó cargar el espejo de revisiones? Distingue "cero pendientes reales" del cero
 * que todavía no sabe — al arrancar, antes del primer `descargarRevisiones()`, el conteo es
 * 0 porque no hay datos, no porque se haya revisado todo. La navegación lo usa para mostrar
 * un badge pululante en vez de prometer "no hay nada que hacer".
 */
export const hayRevisionesCargadas = _revisiones.hayRevisionesCargadas as () => boolean;

// ---------- datos que le faltan a la persona ----------
import * as _faltantes from '../../js/faltantes.js';
import * as _evidenciasUI from '../../js/evidencias.js';
export interface DatoFaltante {
    id: string; tipo: 'fecha_documento'; titulo: string; detalle: string;
    id_visita: string; id_actividad: string; visita: Visita; sector: Sector; actividad: Actividad;
}
export const datosFaltantes = _faltantes.datosFaltantes as () => DatoFaltante[];
/** Abre la ventana para capturar la fecha del documento de una evidencia ya adjunta. */
export const pedirFechaDocumento = _evidenciasUI.pedirFechaDocumento as (
    actividad: Actividad, opciones?: { alCambiar?: () => void; alToast?: Avisar }
) => unknown;

// ---------- avisos al educador ----------
import * as _avisos from '../../js/avisos.js';
export const avisosAbiertos = _avisos.avisosAbiertos as () => AvisoRevision[];
export const avisosSinLeer = _avisos.avisosSinLeer as () => AvisoRevision[];
/** `false` = todavía no se ha bajado nada (distinto de "cero avisos"). */
export const hayAvisosCargados = _avisos.hayAvisosCargados as () => boolean;
export const marcarAvisoLocal = _avisos.marcarLocal as (ids: string[], accion: 'leido' | 'resuelto') => void;

export const ETIQUETAS_RESULTADO = _revisiones.ETIQUETAS_RESULTADO as Record<string, string>;

/** Los veredictos que admite un flujo: los suyos, o los tres de siempre. */
export const resultadosDe = _revisiones.resultadosDe as (
    flujo: FlujoRevision | string
) => ResultadoFlujo[];
export const resultadoDe = _revisiones.resultadoDe as (
    flujo: FlujoRevision | string, valor: string
) => ResultadoFlujo | null;
export const pendientesDe = _revisiones.pendientesDe as (
    flujo: FlujoRevision, visitas?: Visita[]
) => PendienteRevision[];
export const historialDe = _revisiones.historialDe as (
    flujo: string, idAmbito: string
) => Revision[];
export const minutosDeRetraso = _revisiones.minutosDeRetraso as (v: Visita) => number;

/**
 * Registra una revisión. Devuelve `{ ok: false, error }` en vez de lanzar: los rechazos que
 * importan aquí —sin permiso, sin explicación— son cosas que el revisor debe LEER, no
 * excepciones.
 */
export const revisar = _revisiones.revisar as (datos: {
    flujo: string;
    ambito: string;
    idAmbito: string;
    idVisita: string;
    resultado: ResultadoRevision;
    observaciones?: string;
    criterios?: CriterioRevision[];
}) => { ok: boolean; error?: string; revision?: Revision };

/** Qué se mira en un flujo (Actividad, Evidencia, Puntualidad…). */
export const criteriosDe = _revisiones.criteriosDe as (flujo: FlujoRevision | string) => CriterioRevision[];
/** Los criterios de siempre de un flujo, para sembrar la edición en Administración. */
export const criteriosPorDefecto = _revisiones.criteriosPorDefecto as (claveFlujo: string) => CriterioRevision[];
/** Lo ya cerrado de un flujo: el histórico de quién resolvió qué. */
export const cerradosDe = _revisiones.cerradosDe as (
    flujo: FlujoRevision, visitas?: Visita[]
) => PendienteRevision[];
/** Reactiva un elemento cerrado (agrega un veredicto «reabierto»; no borra nada). */
export const reabrir = _revisiones.reabrir as (datos: {
    flujo: string; ambito: string; idAmbito: string; idVisita: string; motivo: string;
}) => { ok: boolean; error?: string; revision?: Revision };

import * as _comentarios from '../../js/comentarios.js';
export const comentariosDeVisita = _comentarios.comentariosDeVisita as (
    idVisita: string
) => Comentario[];
/** Lo que ya se dijo antes de este hospital DE ESTE CLIENTE, de lo más reciente hacia atrás.
 *  El nombre del hospital no es único entre clientes — sin `cliente` mezclaría historiales de
 *  entidades distintas que solo coinciden en el nombre. */
export const historicoDeHospital = _comentarios.historicoDeHospital as (
    hospital: string, cliente: string, opciones?: { excluirVisita?: string | null; limite?: number }
) => Comentario[];

import * as _hilo from '../../js/hilo.js';
/** Los cuatro ámbitos a los que se puede enganchar un comentario. */
export const AMBITOS = _hilo.AMBITOS as { VISITA: string; SECTOR: string; ACTIVIDAD: string; EVIDENCIA: string };
/** El hilo de comentarios completo (lista + redactor), como nodo DOM. Se monta con `NodoVanilla`. */
export const hiloComentarios = _hilo.hiloComentarios as (opciones: {
    ambito: string;
    idAmbito: string;
    visita?: Visita;
    alToast?: Avisar;
    compacto?: boolean;
}) => HTMLElement;

import * as _vistaprevia from '../../js/vistaprevia.js';
/** Devuelve un nodo DOM; se monta con `NodoVanilla` hasta que se porte. */
export const miniaturaEvidencia = _vistaprevia.miniaturaEvidencia as (
    actividad: Actividad
) => HTMLElement | null;

export const puede = _permisos.puede as (modulo: string, accion: string) => boolean;
export const perfilActual = _permisos.perfilActual as () => Perfil | null;
export const tieneEquipo = _permisos.tieneEquipo as () => boolean;
/** Correos en el alcance jerárquico de quien pregunta (incluido uno mismo). Lo resuelve
 *  Postgres de forma recursiva — el cliente solo lee la lista ya armada. */
export const alcance = _permisos.alcance as () => string[];
export const esAdministrador = _permisos.esAdministrador as () => boolean;

// ---------- "ver como" (simulación de rol/usuario para probar permisos) ----------

/** El perfil de la sesión real, ignorando cualquier simulación en curso. */
export const perfilReal = _permisos.perfilReal as () => Perfil | null;
export const enSimulacion = _permisos.enSimulacion as () => boolean;
/** Quién se está simulando, para el banner. `null` si no hay simulación activa. */
export const detalleSimulacion = _permisos.detalleSimulacion as () => {
    tipo: 'usuario' | 'rol'; ref: string; nombre: string;
} | null;
/** Lanza si quien llama no es admin de verdad, o si el correo no tiene perfil. */
export const entrarSimulacionUsuario = _permisos.entrarSimulacionUsuario as (
    correo: string
) => Promise<Perfil>;
/** Lanza si quien llama no es admin de verdad. `efectivas` ya trae la herencia resuelta. */
export const entrarSimulacionRol = _permisos.entrarSimulacionRol as (
    rol: { clave: string; nombre: string; efectivas: string[] }
) => Perfil;
export const salirSimulacion = _permisos.salirSimulacion as () => void;

// ---------- estrategias ----------

import {
    leerEstrategias as _leerEstrategias, upsertEstrategia as _upsertEstrategia,
    archivarEstrategias as _archivarEstrategias, archivarProducto as _archivarProducto,
    moverEtapaEstatus as _moverEtapaEstatus, nuevoId as _nuevoId,
    cerrarEstrategia as _cerrarEstrategia, cambiarValorMensual as _cambiarValorMensual
} from '../../js/storage.js';
export const leerEstrategias = _leerEstrategias as () => Estrategia[];
export const upsertEstrategia = _upsertEstrategia as (e: Estrategia) => Estrategia;
/** Las estrategias no se borran: se archivan. Devuelve cuántas cambiaron. */
export const archivarEstrategias = _archivarEstrategias as (ids: string[], archivar: boolean, quien?: string) => number;
export const archivarProducto = _archivarProducto as (id: string, producto: string, archivar: boolean) => Estrategia | null;
/** Registra un avance (etapa y/o estatus) en la línea de tiempo. */
export const moverEtapaEstatus = _moverEtapaEstatus as (
    id: string,
    cambio: { etapa?: string; estatus?: string; nota?: string },
    actor?: { correo?: string; nombre?: string }
) => Estrategia | null;
/** Finaliza o cierra una estrategia con comentario obligatorio; la archiva. `null` si falta el comentario. */
export const cerrarEstrategia = _cerrarEstrategia as (
    id: string,
    desenlace: Desenlace,
    comentario: string,
    actor?: { correo?: string; nombre?: string }
) => Estrategia | null;
/** Cambia el valor mensual; el servidor solo lo acepta de un administrador. */
export const cambiarValorMensual = _cambiarValorMensual as (
    id: string,
    valor: number | null | undefined,
    actor?: { correo?: string; nombre?: string }
) => Estrategia | null;
export const nuevoId = _nuevoId as (prefijo: string) => string;

export const sincronizarEstrategias = _sync.sincronizarEstrategias as () => Promise<{ enviadas: number }>;
export const descargarEstrategiasEquipo = _sync.descargarEstrategiasEquipo as () => Promise<{
    estrategias: Estrategia[];
}>;
/** Borra en el servidor (mejor esfuerzo — ver el comentario en `js/sync.js`). */

// ---------- pendientes ----------

import { leerPendientes as _leerPendientes, upsertPendiente as _upsertPendiente } from '../../js/storage.js';
export const leerPendientes = _leerPendientes as () => Pendiente[];
export const upsertPendiente = _upsertPendiente as (p: Pendiente) => Pendiente;

export const sincronizarPendientes = _sync.sincronizarPendientes as () => Promise<{ enviadas: number }>;
export const descargarPendientesEquipo = _sync.descargarPendientesEquipo as () => Promise<{
    pendientes: Pendiente[];
}>;

// ---------- Google Calendar (de ida y vuelta) ----------

import * as _calendar from '../../js/googleCalendar.js';
import { CLIENT_ID as _CALENDAR_CLIENT_ID } from '../../js/auth.js';

export const CALENDAR_CLIENT_ID = _CALENDAR_CLIENT_ID as string;
export const tieneAccesoCalendar = _calendar.tieneAccesoCalendar as () => boolean;
export const conectarCalendar = _calendar.conectarCalendar as (
    clientId: string, correo?: string
) => Promise<boolean>;
export const intentarReconexionCalendar = _calendar.intentarReconexionCalendar as (
    clientId?: string, correo?: string
) => Promise<boolean>;
/**
 * Se dispara cuando el servidor confirma que el refresh token de Calendar ya no sirve
 * (contraseña de Google cambiada, acceso revocado a mano, etc.) — el único caso en el que hace
 * falta volver a pedir el permiso. Ver `js/googleCalendar.js`.
 */
export const alReautenticarCalendar = _calendar.alReautenticar as (fn: () => void) => void;

import { cerrarSesion as _cerrarSesion } from '../../js/auth.js';
export const cerrarSesion = _cerrarSesion as () => void;

export interface CompromisoCalendar {
    id: string;
    titulo: string;
    inicio: string;
    fin: string;
    todoElDia: boolean;
    url: string;
    descripcion?: string;
    ubicacion?: string;
    invitados?: string[];
}
export const listarCompromisos = _calendar.listarCompromisos as (
    desdeISO: string, hastaISO: string
) => Promise<CompromisoCalendar[]>;
export const sincronizarEventoVisita = _calendar.sincronizarEventoVisita as (
    visita: Visita
) => Promise<string | null>;
export const borrarEventoVisita = _calendar.borrarEventoVisita as (idEvento?: string) => Promise<void>;

/**
 * "Lo demás" que el equipo tiene en su Google Calendar personal — no visitas, esas ya vienen
 * por `consultarVisitas()`. El token de quien mira nunca lee el calendario de otra persona
 * (Google no lo permite sin que esa persona lo comparta); en vez de eso, cada dispositivo sube
 * lo que su propia lectura de `listarCompromisos()` trajo, y esto lee ese espejo recortado por
 * la misma jerarquía que ya usan las visitas. Ver `20260813_pdt_calendar_compromisos.sql`.
 */
export const subirCompromisosCalendar = _sync.subirCompromisosCalendar as (
    compromisos: CompromisoCalendar[], desdeISO: string, hastaISO: string
) => Promise<{ espejo: boolean }>;

export interface CompromisoCalendarEquipo extends CompromisoCalendar {
    educadorCorreo: string;
}
export const descargarCompromisosCalendarEquipo = _sync.descargarCompromisosCalendarEquipo as (
    desdeISO: string, hastaISO: string
) => Promise<{ compromisos: CompromisoCalendarEquipo[]; espejo: boolean }>;

// ---------- avisos ----------

export type EstadoAviso = 'completa' | 'sin-registrar' | 'programada' | 'faltan-evidencias';

export interface OpcionesAviso {
    estado?: EstadoAviso;
    ms?: number;
    accion?: { texto: string; fn: () => void };
}

export type Avisar = (mensaje: string, opciones?: OpcionesAviso) => void;

// ---------- eliminación de evidencias (solicita el educador, autoriza su jefe) ----------

import * as _eliminacion from '../../js/eliminacionEvidencia.js';
export const solicitudesPorResolver = _eliminacion.solicitudesPorResolver as () => SolicitudEliminacion[];
export const descargarSolicitudes = _eliminacion.descargarSolicitudes as () => Promise<boolean>;
export const resolverEliminacion = _eliminacion.resolverEliminacion as (
    id: string, aprobar: boolean, nota?: string
) => Promise<void>;
