/**
 * El modelo de datos, en un solo lugar.
 *
 * Estos tipos describen lo que YA se guarda en localStorage y se sincroniza con Sheets. No
 * son un diseño nuevo: son la forma existente, escrita. Cambiar algo aquí sin migrar el dato
 * guardado no arregla nada, solo hace que el compilador mienta.
 *
 * Por eso casi todo lo opcional lo es de verdad: hay visitas capturadas hace meses, en
 * versiones anteriores del modelo, que no tienen contacto ni sello ni correo. Marcar esos
 * campos como obligatorios describiría la app que nos gustaría tener, no la que corre.
 */

// ---------- ciclo de vida ----------

export type EstadoVisita = 'programada' | 'en-proceso' | 'finalizada' | 'cancelada';

/**
 * La salud del registro. Se CALCULA, no se guarda: es una lectura sobre lo capturado, y
 * persistirla permitiría que contradijera a los datos de los que sale.
 */
export type SaludVisita = 'neutra' | 'sin-registrar' | 'faltan-evidencias' | 'completa' | 'cancelada';

export type EstadoSector = 'pendiente' | 'en-proceso' | 'finalizado';

/** Modo de un campo capturable, resuelto por tipo de actividad desde Administración. */
export type ModoCampo = 'obligatorio' | 'obligatorio-despues' | 'opcional' | 'solo-lectura' | 'oculto';

// ---------- marcas de tiempo y lugar ----------

/**
 * El hecho de haber estado ahí. Inmutable una vez escrito.
 *
 * `precision_m` se guarda junto a las coordenadas a propósito: una ubicación sin su margen de
 * error invita a tratarla como exacta, y dentro de un hospital el GPS se equivoca por decenas
 * de metros con normalidad.
 */
export interface Marca {
    momento: string;                  // ISO 8601
    lat?: number;
    lng?: number;
    precision_m?: number;
    direccion?: string;
    usuario?: string;
    dispositivo?: string;
}

/**
 * Sello de guardado. Su PRESENCIA es lo que distingue un hecho de un borrador; no hay una
 * bandera `bloqueada` aparte que pudiera contradecirlo.
 */
export interface Sello {
    momento: string;
    usuario?: string;
    usuario_correo?: string;
    dispositivo?: string;
    /** El sello se reconstruyó en una migración; no lo puso nadie al guardar. */
    migrada?: boolean;
    migrado?: boolean;
}

export interface Reagenda {
    momento: string;
    usuario?: string;
    motivo?: string;
    antes: { dia: string; hora_inicio: string; hora_fin: string };
    despues: { dia: string; hora_inicio: string; hora_fin: string };
}

// ---------- el árbol ----------

/**
 * `pendiente` = todavía no se eligió archivo. `local` = hay archivo en el teléfono esperando
 * señal. `subida` = ya está en Drive.
 *
 * Los tres estados importan: `pendiente` y `local` se ven igual en la lista —falta evidencia—
 * pero solo `local` significa que hay algo que subir, y confundirlos haría que la cola
 * intentara enviar archivos que no existen.
 */
export type EstadoEvidencia = 'pendiente' | 'local' | 'subida';

/** Una evidencia es un ARCHIVO. Dónde vive lo decide el repositorio, no quien la muestra. */
export interface Evidencia {
    estado: EstadoEvidencia;
    nombre?: string;
    mime?: string;
    url?: string;
    tipo?: string;                    // "Fotografía", "Lista de asistencia"…
    fecha_documento?: string;
    /** Cuándo se adjuntó el archivo (fecha de REGISTRO; distinta de la del documento y la de la visita). */
    adjuntada?: string;
    /** Por qué falló la última subida automática (solo local; no viaja a la nube). */
    ultimo_error?: string;
    intentos?: number;
    ultimo_intento?: string;
}

export interface Material {
    id: string;
    /** Cuándo se capturó (fecha de registro). */
    creado?: string;
    material: string;
    cantidad?: string | number;
    unidad?: string;
    origen?: string;
    sector?: string;
}

export interface Contacto {
    nombre?: string;
    cargo?: string;
    servicio?: string;
}

export interface Actividad {
    id: string;
    tipo?: string;
    area_visitada?: string;
    creada?: string;
    /** Sin sello es un borrador: existe para no perderse, pero todavía no afirma nada. */
    guardada?: Sello;
    contacto?: Contacto;
    materiales?: Material[];
    evidencia?: Evidencia;
    tipo_evidencia?: string;
    fecha_documento?: string;
    /** Solo para tipo "Seguimiento": qué resultó. Obligatorio como la evidencia — no bloquea
     *  el guardado, se puede completar después. Ver `valorDe` en validators/requisitos.ts. */
    resultado_seguimiento?: string;
    /** Solo si viene de "Subir Actividad" con más de un sector elegido: TODOS los sectores que
     *  cubre (incluido el sector "ancla" donde vive físicamente esta actividad). Una actividad
     *  normal (un sector) no trae esto — su único sector es el que la contiene. Con esto, una
     *  sola evidencia/resultado sirve para varios sectores en vez de pedir una copia por cada
     *  uno; los demás sectores quedan solo como referencia. Ver `actividadesDeSector`. */
    sectores_ids?: string[];
}

/** Lo que se captura por grupo de artículo cuando un sector trabaja varios. */
export interface DatosGrupo {
    objetivo: string;
    origen: string[];
    solicitado: string;
}

export interface Sector {
    /** Detalle por grupo de artículo; `objetivo`, `origen` y `solicitado_por` llevan el consolidado. */
    objetivos_grupo?: Record<string, DatosGrupo>;
    id: string;
    /** Cuándo se agregó el sector (fecha de registro). */
    creado?: string;
    nombre: string;
    objetivo?: string;
    origen?: string[];
    solicitado_por?: string;
    /** Sin sello el sector sigue siendo editable: la visita aún es un borrador. */
    guardado?: Sello;
    actividades?: Actividad[];
    /** true = venía en el plan (agenda/Estrategia); false/ausente = se agregó sobre la marcha
     *  (a mano, o desde "Subir Actividad" como sector trabajado sin haber sido programado). */
    programado?: boolean;
}

export interface Visita {
    id: string;
    /** Si es una cita de seguimiento: la visita que la originó y para qué se regresa. */
    id_visita_origen?: string;
    motivo_seguimiento?: string;
    /** Cuándo se generó el registro de la visita (fecha de CAPTURA): distinta del día de la
     *  visita (`dia`) y de la fecha de cada documento. Nunca se reescribe. */
    creada?: string;
    educador?: string;
    educador_correo?: string;
    /** Si no es 'cliente', el tiempo no se dedica a un cliente sino a otra cosa —trabajo
     *  interno, una capacitación, un evento—. Ausente equivale a 'cliente': las visitas de
     *  siempre no cambian de significado. */
    tipo?: 'cliente' | 'administrativo' | 'evento';
    /** Qué es, cuando `tipo` no es 'cliente'. Cliente y Hospital no aplican; esto los
     *  reemplaza como lo que identifica el bloque de tiempo. */
    motivo?: string;
    cliente?: string;
    /** El nombre en `cliente` es texto libre, no del catálogo: alguien que todavía no está
     *  dado de alta pero al que ya se le puede visitar y generar actividades. Por eso no
     *  tiene Zona/Ejecutivo ni Estrategia — esas dependen del catálogo, que un prospecto
     *  todavía no tiene. */
    es_prospecto?: boolean;
    hospital?: string;
    /** "Gpo. vendedores" del cliente (hoja Clientes). Se resuelve solo al elegir el cliente;
     *  el campo queda editable por si el catálogo no trae ese cliente todavía. */
    zona?: string;
    /** Automático: Zona → Ejecutivo (hoja Ejecutivos). No es el "solicitado_por" del sector
     *  —ese es por sector y puede variar—; este es a quién le reporta esa zona. */
    ejecutivo?: string;
    /** Libre, distinta de los comentarios: una nota de planeación, no una conversación. */
    notas?: string;
    /** Qué Estrategia (Cliente × Sector × Grupo de Artículo) avanza esta visita, si el
     *  educador eligió una al agendar. Opcional: una visita sin estrategia sigue siendo una
     *  visita normal — no todo cliente tiene un plan activo. */
    id_estrategia?: string;
    /** TODAS las estrategias que esta visita avanza (una visita puede trabajar varias, p. ej. una
     *  por sector o por grupo de artículo). `id_estrategia` se conserva con la primera para lo que
     *  ya lo lee (Sheets, indicadores, visitas guardadas antes de esto). Se lee siempre con
     *  `idsEstrategiasDe`, que resuelve también las visitas viejas de un solo id. */
    ids_estrategias?: string[];
    dia?: string;                     // 'YYYY-MM-DD'
    hora_inicio?: string;             // 'HH:MM'
    hora_fin?: string;
    estado?: EstadoVisita | string;   // abierta a propósito: agregar uno no debe romper nada
    check_in?: Marca;
    check_out?: Marca;
    reagendas?: Reagenda[];
    motivo_cancelacion?: string;
    /** Visita en captura. Desaparece al guardar; su ausencia es lo que la vuelve real. */
    borrador?: boolean;
    sectores?: Sector[];
    sincronizado?: boolean;
    /** Id del evento espejo en Google Calendar (el del propio educador), si se conectó. */
    calendar_event_id?: string | null;
    /**
     * Se guardó sin poder reflejarse en Calendar (desconectado, token vencido, error de red).
     * Metadato local: el backend lo ignora (no está en sus columnas). `sincronizarCalendar()`
     * (`js/sync.js`) lo lee en el loop de fondo para crear el evento en cuanto Calendar esté
     * disponible.
     */
    calendar_pendiente?: boolean;
}

/**
 * Cliente × Sector × Grupo de Artículo: qué plan se va a trabajar ahí. A diferencia de una
 * visita, no tiene dueño ni sello — cualquier educador o gerente la escribe o la corrige, y el
 * último en guardar manda. Alimenta la planeación: al agendar un sector, esto dice qué se
 * pretende conseguir con ese cliente en ese grupo de artículo.
 */
/**
 * Un tránsito de etapa: NO se edita ni se borra, se agrega uno nuevo cuando la etapa cambia.
 * No es lineal — puede ir de Negociación a Presentación y volver — así que esto no valida
 * secuencia, solo registra quién y cuándo. La etapa VIGENTE de la estrategia es la más
 * reciente de este arreglo (`etapas[etapas.length - 1]`, ya viene ordenado del servidor).
 */
export interface EtapaHistorial {
    etapa?: string;
    estatus?: string;
    momento: string;          // ISO 8601
    actor_correo?: string;
    actor_nombre?: string;
    nota?: string;
}

export type Desenlace = 'finalizado' | 'cerrado';

export interface Estrategia {
    id: string;
    cliente: string;
    sector?: string;
    grupo_articulo?: string;
    /** Recuperación / Conversión / Catalogación / Ventas / BI / Desviación / Incremento —
     *  catálogo administrable, ver `tiposEstrategia()`. */
    tipo_estrategia?: string;
    /** Texto libre que explica la estrategia; va justo después del tipo. */
    descripcion?: string;
    etapa?: string;
    /** Pendiente / En curso / En revisión — ver `estatusEstrategia()`. */
    estatus?: string;
    /** Valor mensual proyectado en pesos; opcional. Solo un administrador lo modifica después. */
    valor_mensual?: number;
    /** Cómo terminó: 'finalizado' (se concretó) o 'cerrado' (no se concretó). Archiva la estrategia. */
    desenlace?: Desenlace;
    desenlace_comentario?: string;
    desenlace_en?: string;
    desenlace_por?: string;
    /** Nota de bitácora aún no subida (p. ej. el avance dicho al terminar una visita); la lee el
     *  servidor una sola vez y el cliente la limpia al sincronizar. */
    nota_evento?: string;
    proyecto?: string;
    /** Materiales/productos involucrados — varios, elegidos del catálogo del sector (ver
     *  `buscarMateriales`). Antes era texto libre de uno solo; una fila vieja que aún traiga
     *  un string se envuelve en un arreglo de un elemento al leerla (`js/storage.js`). */
    productos?: string[];
    observaciones?: string;
    /** Archivada: se oculta por defecto y se puede desarchivar. Nunca se borra. */
    archivada?: boolean;
    archivada_en?: string;
    archivada_por?: string;
    /** Productos archivados dentro de la estrategia (siguen en `productos`, se ven tachados). */
    productos_archivados?: string[];
    /** Nota del último avance; la lee el servidor al registrar el tránsito. */
    nota_avance?: string;
    actualizado?: string;          // ISO 8601
    actualizado_por?: string;
    actualizado_correo?: string;
    sincronizado?: boolean;
    /** Línea de tiempo completa de etapas — la llena el servidor al leer, nunca se edita a
     *  mano. Ver `EtapaHistorial`. */
    etapas?: EtapaHistorial[];
}

/** Una fila de catálogo administrable con el patrón ficha+activo (Flujos, Roles, y ahora
 *  Estrategia-tipos/Etapas): clave estable, nombre visible, activo/inactivo, orden de lista. */
export interface CatalogoFicha {
    clave: string;
    nombre: string;
    descripcion?: string;
    activo: boolean;
    orden: number;
    /** Cuántas filas ya lo usan — decide si Administración deja borrarlo o solo desactivarlo. */
    usos?: number;
}

export interface BorradorCatalogosEstrategia {
    tipos: CatalogoFicha[];
    etapas: CatalogoFicha[];
}

/**
 * Lo que quedó por resolver de una visita. Se ofrece al hacer check-out y se sigue viendo
 * después como su propia lista — sin dueño formal: cualquiera en el equipo puede marcarlo
 * resuelto, no solo quien lo creó, por eso `resuelto_por`/`resuelto_correo` son campos propios
 * y no se infieren de `creado_correo`.
 */
/**
 * Lo que un revisor le devolvió al educador (rechazado, requiere corrección…). Lo crea el servidor
 * al guardar la revisión; el educador lo ve en "Avisos" con la observación y un acceso a la visita.
 */
export interface AvisoRevision {
    id: string;
    tipo: string;
    flujo?: string;
    ambito?: string;
    id_ambito?: string;
    id_visita?: string;
    resultado?: string;
    /** El veredicto, para leerse: «Requiere corrección». */
    etiqueta?: string;
    /** «Requiere corrección · Evidencias». */
    titulo: string;
    /** La observación del revisor: qué hay que resolver. */
    detalle?: string | null;
    cliente?: string | null;
    hospital?: string | null;
    dia_visita?: string | null;
    revisor?: string | null;
    creado_en: string;
    leido_en?: string | null;
    resuelto_en?: string | null;
    resuelto_motivo?: string | null;
}

export interface Pendiente {
    id: string;
    id_visita?: string;
    cliente?: string;
    hospital?: string;
    descripcion: string;
    estado: 'abierto' | 'resuelto';
    creado_por?: string;
    creado_correo?: string;
    creado_en?: string;             // ISO 8601
    resuelto_en?: string;           // ISO 8601
    resuelto_por?: string;
    resuelto_correo?: string;
    sincronizado?: boolean;
}

// ---------- personas y permisos ----------

/** Un permiso es siempre `modulo.accion`. Nunca un rol: los roles cambian, los permisos no. */
export type Permiso = string;

export interface Perfil {
    correo: string;
    nombre: string;
    rol: string;
    es_admin: boolean;
    permisos: Permiso[];
    /** Correos que este usuario puede ver. Lo resuelve Postgres, no el cliente. */
    alcance: string[];
    /** Zonas que puede operar HOY (titular + cobertura vigente). Dimensión distinta de
     *  `alcance`: esa es jerarquía de personas, esta es territorio de clientes. */
    zonas: string[];
    /** true / false / null: "no tiene" y "todavía no sé" son cosas distintas. */
    invitado: boolean | null;
    invitacion_estado?: string;
    origen: 'supabase' | 'cache' | 'respaldo' | string;
}

export interface Sesion {
    /** Sesión propia de la app; falta en sesiones antiguas de Google. */
    sesion_token?: string;
    correo: string;
    nombre?: string;
    foto?: string;
    id_token: string;
    expira?: number;
}

// ---------- comentarios y revisiones ----------

export type AmbitoComentario = 'visita' | 'sector' | 'actividad' | 'evidencia';

/** Un comentario nunca se edita ni se borra. */
export interface Comentario {
    id: string;
    ambito: AmbitoComentario;
    id_ambito: string;
    id_visita?: string;
    texto: string;
    /**
     * Quién lo escribió. Se llama `usuario` y no `autor` porque así lo escribe
     * `js/comentarios.js` y así viaja a Supabase; el tipo decía `autor` y nadie lo usaba,
     * de modo que el primer componente que lo leyera habría pintado `undefined` sin que
     * `tsc` dijera nada.
     */
    usuario?: string;
    usuario_correo?: string;
    momento: string;
    sincronizado?: boolean;
}

/**
 * El valor que se guarda como veredicto.
 *
 * Es `string` y no una unión cerrada a propósito: cada flujo declara los suyos y pueden
 * llegar de la base de datos sin desplegar la app. Los tres de siempre se nombran aparte
 * porque siguen siendo el vocabulario por defecto, no porque sean los únicos.
 */
export type ResultadoRevision = string;

export type ResultadoClasico = 'aprobado' | 'rechazado' | 'correccion';

/**
 * Un veredicto posible, con todo lo que la app necesita saber de él.
 *
 * Que esté todo aquí es el punto: ningún componente pregunta "¿este es el aprobado?" para
 * decidir un color, un estilo o si exige explicación.
 */
export interface ResultadoFlujo {
    /**
     * Al guardar este veredicto, el educador recibe un aviso en la app con la observación del
     * revisor. Si no se declara: avisa cuando el veredicto no acepta el trabajo (`acepta: false`) o,
     * en flujos sin veredictos propios, cuando es «rechazado» o «requiere corrección».
     */
    avisa_educador?: boolean;
    /** Lo que se guarda y lo único que viaja al servidor. */
    valor: string;
    /** Participio, para el historial: «Aprobado el 3 de julio». */
    etiqueta: string;
    /** Imperativo, para el botón: «Aprobar». */
    accion: string;
    /** Cromía de salud, la misma del calendario y el tablero. */
    tono: string;
    /** Peso visual del botón. */
    estilo?: 'principal' | 'txt' | 'peligro';
    /** No se puede mandar sin explicar por qué. */
    exige_observaciones?: boolean;
    /**
     * El trabajo se da por bueno.
     *
     * Eje distinto de `cierra`: «rechazado» cierra la revisión y no acepta el trabajo;
     * «requiere corrección» ni acepta ni cierra. Un «parcial» futuro podría aceptar y cerrar.
     */
    acepta?: boolean;
    /** Saca el elemento de la cola. Si es `false`, vuelve al educador. */
    cierra?: boolean;
}

export interface FlujoRevision {
    clave: string;
    nombre: string;
    ambito: 'visita' | 'actividad';
    /** Permiso que habilita este flujo, en forma `modulo.accion`. */
    permiso: Permiso;
    orden: number;
    descripcion?: string;
    /**
     * Los veredictos que admite este flujo. Si falta, se usan los tres de siempre — que es
     * el caso de todos los flujos que ya existen en la base.
     */
    resultados?: ResultadoFlujo[];
    /** Qué se mira en este flujo. Si falta, se usan los de `CRITERIOS_POR_FLUJO`. */
    criterios?: CriterioRevision[];
}

/** Una petición de eliminar una evidencia ya subida; la autoriza el jefe a cargo. */
export interface SolicitudEliminacion {
    id: string;
    id_actividad: string;
    id_visita?: string;
    nombre_archivo?: string | null;
    cliente?: string | null;
    solicitante_correo: string;
    solicitante?: string | null;
    motivo: string;
    estado: 'pendiente' | 'aprobada' | 'rechazada';
    resuelto_por?: string | null;
    nota?: string | null;
    creado_en: string;
    resuelto_en?: string | null;
    /** Le toca decidir a quien la ve (la tiene a cargo, o es administrador; nunca quien la pidió). */
    puedo_resolver: boolean;
}

/** Un punto concreto que se juzga en una revisión (Actividad, Evidencia, Puntualidad…). */
export interface CriterioRevision {
    clave: string;
    etiqueta?: string;
    /** `true` cumple, `false` no cumple. Sin marcar no se guarda. */
    ok?: boolean;
}

export interface Revision {
    id: string;
    /** Lo que el revisor marcó criterio por criterio, si el flujo los tiene. */
    criterios?: CriterioRevision[];
    flujo: string;
    ambito: 'visita' | 'actividad';
    id_ambito: string;
    id_visita?: string;
    resultado: ResultadoRevision;
    observaciones?: string;
    revisor?: string;
    revisor_correo?: string;
    momento: string;
    /**
     * Desempate. Dentro de una transacción `now()` es constante, así que un lote subido junto
     * comparte `momento`; sin esto, "la revisión vigente" saldría al azar.
     */
    seq?: number;
    sincronizado?: boolean;
}

/**
 * Un elemento en la cola de revisión.
 *
 * Lo arma `js/revisiones.js` a partir del árbol de la visita. Trae la visita entera —y la
 * actividad, si el flujo es de ámbito actividad— porque el revisor necesita el contexto para
 * juzgar: quién, dónde, cuándo. Sin eso hay que abrir otra pantalla por cada elemento, y una
 * bandeja que obliga a eso se deja de revisar.
 */
export interface PendienteRevision {
    flujo: string;
    ambito: 'visita' | 'actividad';
    /** Id de lo que se revisa: la visita o la actividad, según el ámbito. */
    id_ambito: string;
    id_visita: string;
    educador?: string;
    educador_correo?: string;
    visita: Visita;
    titulo: string;
    detalle: string;
    actividad?: Actividad;
    sector?: Sector;
}

// ---------- catálogos y administración ----------

/** Una entrada de `CAMPOS_ACTIVIDAD`: qué campo es y en qué modo cae si nadie lo configura. */
export interface CampoConfigurable {
    id: string;
    etiqueta: string;
    defecto: ModoCampo;
    /** Los modos que admite; sin esto, todos salvo "obligatorio-despues". */
    modos?: ModoCampo[];
    /** 'material' = campo de la ventana "Agregar material", no de la actividad. */
    ambito?: 'material';
}

/** Un campo de visita/sector/estrategia. `fijo` = lo necesita el sistema; no se configura. */
export interface CampoFormulario {
    id: string;
    etiqueta: string;
    fijo?: boolean;
    /** No admite "oculto": el campo es el cuerpo del formulario, solo se decide si se exige. */
    sinOculto?: boolean;
    defecto?: ModoCampo;
}

export type IdFormulario = 'visita' | 'sector' | 'estrategia' | 'reagendar' | 'cancelar';
export type ConfigFormularios = Partial<Record<IdFormulario, Record<string, ModoCampo>>>;

export interface TipoActividad {
    nombre: string;
    /**
     * Banderas heredadas de cuando la configuración era booleana. Se conservan porque la hoja
     * de cálculo sigue teniendo esas columnas y un administrador las lee ahí; `campos` es la
     * fuente real.
     */
    evidencia?: boolean;
    materiales?: boolean;
    campos?: Record<string, ModoCampo>;
}

export interface Educador {
    nombre: string;
    correo: string;
}

/** Un tema de marca creado desde Administración → Apariencia. Solo dos colores se editan
 *  (`paper`, `ink`); el resto de la paleta se deriva (`derivarTema`, `color.ts`). */
export interface TemaPersonalizado {
    clave: string;
    nombre: string;
    modo: 'claro' | 'oscuro';
    paper: string;
    ink: string;
}

/** Lo que Administración edita y sube. Es el catálogo entero, no un parche. */
/** Reglas de captura ajustables desde Administración (no son un modo de campo). */
export interface ReglasCaptura {
    /** Origen del material con solo números: mínimo de dígitos. */
    origen_min_digitos: number;
    /** Origen del material con letras u otros caracteres: mínimo de caracteres. */
    origen_min_caracteres: number;
}

export interface BorradorCatalogo {
    tipos_actividad: TipoActividad[];
    origenes: string[];
    areas: string[];
    unidades: string[];
    tipos_evidencia: string[];
    sectores_ocultos: string[];
    educadores: Educador[];
    /** Correos, no nombres: el correo es lo que la sesión verifica. */
    admins: string[];
    temas: TemaPersonalizado[];
    /** Modo de cada campo de visita/sector/estrategia. */
    formularios: Record<string, Record<string, ModoCampo>>;
    reglas_captura: ReglasCaptura;
}

/** Lo que hay guardado en local. Todo opcional: puede no haber sincronizado nunca. */
export interface Catalogo extends Partial<BorradorCatalogo> {
    /** Los sectores que existen en Materiales. No se editan aquí, se curan. */
    sectores?: string[];
}

// ---------- indicadores ----------

export interface IndicadoresEducador {
    correo: string;
    nombre: string;
    visitas: number;
    realizadas: number;
    canceladas: number;
    actividades: number;
    evidencias_pendientes: number;
    reagendaciones: number;
    minutos: number;
    /** Nunca debe pasar de 100: un porcentaje imposible desacredita todo el tablero. */
    cumplimiento: number;
    horas: number;
}

// ---------- RBAC: roles, capacidades, usuarios ----------

/**
 * Un rol tal como lo devuelve `pdt_roles_admin`.
 *
 * `capacidades` son las PROPIAS del rol —lo que la pantalla deja marcar—; `efectivas` suma las
 * heredadas de `hereda_de`, resueltas por Postgres. La pantalla edita `capacidades` y solo
 * muestra `efectivas` para que se vea qué concede de verdad.
 */
export interface RolAdmin {
    clave: string;
    nombre: string;
    descripcion: string | null;
    orden: number;
    activo: boolean;
    /** Un rol del sistema (p. ej. `administrador`) no se puede borrar ni desactivar. */
    sistema: boolean;
    hereda_de: string | null;
    capacidades: string[];
    efectivas: string[];
    /** Cuántos usuarios lo tienen hoy: si es más de cero, no se puede borrar. */
    usuarios: number;
    /** Cuántos roles heredan de él: si es más de cero, no se puede borrar. */
    herederos: number;
}

/** Una capacidad del catálogo, tal como la devuelve `pdt_capacidades_admin`. */
export interface CapacidadAdmin {
    clave: string;
    modulo: string;
    accion: string;
    nombre: string;
    descripcion: string | null;
    grupo: string;
    orden: number;
}

/**
 * Un usuario tal como lo devuelve `pdt_usuarios_admin`: sus roles y su jerarquía en un solo
 * lugar, porque las tres cosas —el correo, sus roles, a quién ve— se editan juntas.
 */
export interface UsuarioAdmin {
    correo: string;
    nombre: string | null;
    activo: boolean;
    roles: string[];
    invitacion: string | null;
    /** Quién ve a este correo en su alcance. */
    jefes: string[];
    /** A quién ve este correo en su alcance. Es lo que edita el panel de Jerarquía. */
    subordinados: string[];
}

/** Lo que la pantalla de Accesos edita: el espejo local de `leerRBAC`. */
export interface BorradorRBAC {
    roles: RolAdmin[];
    capacidades: CapacidadAdmin[];
    usuarios: UsuarioAdmin[];
}

// ---------- reporte de actividades ----------

/** Qué Sector puede ver cada gerente en el reporte de Actividades. */
export interface GerenteSector {
    gerente_correo: string;
    sectores: string[];
}

/** Una fila del detalle: actividad × sector × material, ya cruzada con los catálogos. */
export interface FilaDetalleActividad {
    no_doc: number | null;
    id_actividad: string;
    fecha_carga: string;
    fecha_documento: string;
    educador: string;
    educador_correo: string;
    tipo: string;
    sector: string;
    no_cliente: string;
    razon_social: string;
    hospital: string;
    grupo_articulo: string;
    codigo: string;
    articulo: string;
    resultado: string;
    folio: string;
    contacto_nombre: string;
    contacto_cargo: string;
    contacto_servicio: string;
    gerencia_marca: string;
    id: string;
    gerente_sector: string;
    id_cliente: string;
    id_articulo: string;
    id_cliente_articulo: string;
    id_cliente_articulo_periodo: string;
    id_directorio: string;
    of_vtas: string;
    oficina_ventas: string;
    zona: string;
    grupo_clientes: string;
    region: string;
    evidencia_link: string;
    /** Hay archivo subido, aunque la copia en Drive todavía no exista. */
    evidencia_archivo: boolean;
}

/** Una fila granular del reporte: el cliente arma la tabla mensual y el ranking con esto. */
export interface FilaReporteActividad {
    id_visita: string;
    id_actividad: string;
    /** A quién se le atribuye, según quién llevaba a `educador_correo` EN LA FECHA de esta
     *  fila — no el organigrama de hoy. `null` si nadie lo llevaba esa fecha (huérfano). */
    jefe_correo: string | null;
    jefe: string | null;
    educador_correo: string;
    educador: string;
    tipo: string;
    sector: string;
    cliente: string;
    hospital: string;
    fecha: string;
    hora_inicio: string;
    hora_fin: string;
    estado_visita: string;
    area_visitada: string;
    contacto_nombre: string;
    contacto_cargo: string;
    contacto_servicio: string;
    evidencia_estado: string;
    evidencia_url: string;
    /** 'YYYY-MM', para agrupar por mes en el cliente. */
    mes: string;
}

export interface ReporteActividades {
    total: number;
    por_sector: Array<{ sector: string; n: number }>;
    por_actividad: Array<{ tipo: string; n: number }>;
    filas: FilaReporteActividad[];
}

export interface FiltroReporteActividades {
    desde?: string;
    hasta?: string;
    sector?: string;
    actividad?: string;
    educador?: string;
}

// ---------- histórico pre-AppSheet ----------

/** Fila de `pdt_historico_actividades` — Excel "Registro Actividades_Educador Clínico". */
export interface FilaHistoricoActividad {
    no_doc: number | null;
    fecha_carga: string | null;
    fecha_documento: string | null;
    educador_nombre: string | null;
    educador_correo: string | null;
    tipo_actividad: string | null;
    cliente_no: string | null;
    cliente_razon_social: string | null;
    hospital: string | null;
    sector: string | null;
    grupo_articulo: string | null;
    articulo_codigo: string | null;
    articulo: string | null;
    resultado: string | null;
    folio: string | null;
    contacto_responsable: string | null;
    contacto_cargo: string | null;
    servicio: string | null;
    gerencia_marca: string | null;
}

/** Fila de `pdt_historico_plan_trabajo` — Excel "Registro Plan de Trabajo - Educador Clínico". */
export interface FilaHistoricoPlanTrabajo {
    anio: number | null;
    mes: string | null;
    semana: number | null;
    dia_semana: string | null;
    fecha: string | null;
    educador_nombre: string | null;
    educador_correo: string | null;
    gerencia_marca: string | null;
    hora_inicio: string | null;
    hora_llegada: string | null;
    puntualidad: string | null;
    justificacion: string | null;
    zona: string | null;
    cliente_no: string | null;
    cliente: string | null;
    hospital: string | null;
    area_visitada: string | null;
    sector: string | null;
    objetivo: string | null;
    efectividad: string | null;
    origen_actividad: string | null;
    solicitante: string | null;
    notas: string | null;
    comentarios: string | null;
}

// ---------- territorios ----------

/** Una zona con su titular. Una zona, un titular — nunca ambigua. */
export interface TitularZona {
    zona: string;
    educador_correo: string;
}

/**
 * Cobertura temporal: `educador_correo` puede operar `zona` sin dejar de existir el titular.
 * `id` es un uuid real una vez guardada en Supabase; una fila nueva sin guardar todavía usa un
 * id temporal generado en el cliente (ver `nuevaCobertura` en `borradorTerritorios.ts`) para
 * poder distinguirla de una ya existente al calcular el diff.
 */
export interface CoberturaZona {
    id: string;
    zona: string;
    educador_correo: string;
    desde: string;             // ISO 8601
    hasta: string | null;      // null = indefinida
    motivo: string | null;
    creado_por?: string;
}

/**
 * Un cliente suelto, fuera de sus zonas, que un educador puede ver por excepción puntual —
 * distinto de `CoberturaZona`: aquella presta una zona ENTERA, esto un cliente contado. Misma
 * forma que `CoberturaZona` salvo por `cliente` en vez de `zona`.
 */
export interface ExcepcionCliente {
    id: string;
    cliente: string;
    educador_correo: string;
    desde: string;             // ISO 8601
    hasta: string | null;      // null = indefinida
    motivo: string | null;
    creado_por?: string;
}

/** Lo que la pantalla de Territorios edita: el espejo local de `leerTerritorios`. */
export interface BorradorTerritorios {
    titulares: TitularZona[];
    coberturas: CoberturaZona[];
    excepcionesCliente: ExcepcionCliente[];
}

// ---------- flujos de revisión administrables ----------

/**
 * Un flujo de revisión tal como lo devuelve `pdt_flujos_revision_admin`.
 *
 * `resultados` es `null` cuando el flujo usa los tres veredictos de siempre
 * (aprobado/rechazado/corrección) — ver `RESULTADOS_POR_DEFECTO` en `js/revisiones.js`.
 */
export interface FlujoAdmin {
    clave: string;
    nombre: string;
    descripcion: string | null;
    ambito: 'visita' | 'actividad';
    /** `modulo.accion`: debe existir en el catálogo de capacidades (`pdt_capacidades`). */
    permiso: string;
    activo: boolean;
    orden: number;
    resultados: ResultadoFlujo[] | null;
    /**
     * Qué se revisa en este flujo (Actividad, Evidencia, Puntualidad…). `null` = los de siempre
     * (`CRITERIOS_POR_FLUJO`); una lista —incluso vacía— es la que quedó configurada.
     */
    criterios: CriterioRevision[] | null;
    /** Cuántas revisiones ya se guardaron con este flujo: si es más de cero, no se borra. */
    revisiones: number;
}

/** Lo que la pantalla de Flujos edita: el espejo local de `leerFlujos`. */
export interface BorradorFlujos {
    flujos: FlujoAdmin[];
}
