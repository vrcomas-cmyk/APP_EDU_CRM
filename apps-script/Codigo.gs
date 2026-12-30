/**
 * Backend de la PWA "Gestor de Visitas" (DEGASA).
 *
 * Cómo publicarlo:
 *   1. Abre el MISMO proyecto de Apps Script que ya usabas (el que está pegado al documento
 *      donde se guardan las visitas).
 *   2. Pega este archivo completo (reemplaza lo que haya).
 *   3. Revisa la CONFIGURACIÓN de abajo.
 *
 *   4. PERMISOS DE DRIVE (el paso que rompe todo si se salta):
 *      Este script escribe en Drive; antes solo leía Sheets. Apps Script NO amplía los
 *      permisos solo porque cambie el código: los toma del manifiesto. Volver a autorizar
 *      sin tocarlo te vuelve a dar exactamente el mismo permiso insuficiente, y la subida
 *      falla con "No cuentas con el permiso para llamar a DriveApp.Folder.createFile".
 *
 *      a) ⚙ Configuración del proyecto → marca "Mostrar el archivo de manifiesto
 *         appsscript.json en el editor".
 *      b) Abre appsscript.json y asegúrate de que "oauthScopes" incluya:
 *              "https://www.googleapis.com/auth/spreadsheets"
 *              "https://www.googleapis.com/auth/drive.file"
 *         (hay una copia lista en apps-script/appsscript.json; si tu manifiesto ya tiene
 *          zona horaria u otras claves, solo AGREGA oauthScopes, no lo reemplaces entero).
 *
 *         "drive.file" = el script solo alcanza los archivos que él mismo crea, no el resto
 *         de tu Drive. Por eso NO puede escribir en una carpeta que hayas hecho a mano.
 *
 *      c) Guarda, selecciona la función "autorizar" y dale Ejecutar. Debe pedirte permisos
 *         DE NUEVO y mencionar Google Drive. En el registro tiene que decir
 *         "✅ Escritura en Drive OK" y "✅ Todo listo".
 *
 *      d) UNA SOLA VEZ: el registro de "autorizar" trae la URL de la carpeta que creó
 *         ("Evidencias Visitas"). Ábrela y MUÉVELA dentro de tu carpeta "Evidencias".
 *         El id no cambia, así que el script la sigue alcanzando, y a partir de ahí todo
 *         queda archivado así:
 *
 *              Evidencias/                        <- tu carpeta
 *                  Evidencias Visitas/            <- la del script, ya movida
 *                      100000 HOSPITAL X/         <- una por cliente, automáticas
 *                          foto.jpg
 *                      100001 CLINICA Y/
 *                          acta.pdf
 *
 *         Déjala en Mi unidad. Si la mueves a una unidad COMPARTIDA el script puede perder
 *         el acceso y crear otra carpeta.
 *      d) Si NO te vuelve a pedir permisos, Google está reusando el token viejo: entra a
 *         https://myaccount.google.com/permissions, quita el acceso de este proyecto y
 *         repite el paso (c).
 *
 *   5. PERMISO DE CONEXIÓN EXTERNA (el mismo problema que el de Drive, pero con otro permiso):
 *      Desde que el login verifica el id_token con Google y ahora también consulta Supabase
 *      para saber quién es admin, el script necesita "script.external_request". Si ves el
 *      error "Los permisos especificados no son suficientes para llamar a UrlFetchApp.fetch",
 *      es este paso el que falta — y NO se arregla corriendo "autorizar" ni
 *      "revisarConfiguracion": ninguna de las dos toca UrlFetchApp, así que ejecutarlas no
 *      pide este permiso aunque ya esté en el manifiesto.
 *
 *      a) Confirma que "oauthScopes" en appsscript.json incluya también:
 *              "https://www.googleapis.com/auth/script.external_request"
 *      b) Selecciona la función "probarConexionExterna" (no otra) y dale Ejecutar. Esa sí
 *         llama a UrlFetchApp, así que ahora SÍ te va a pedir el permiso nuevo. Acepta.
 *      c) El registro debe decir "✅ Conexión externa OK".
 *      d) Igual que con Drive: si no te vuelve a pedir permisos, quita el acceso en
 *         https://myaccount.google.com/permissions y repite (b).
 *
 *   6. Implementar → Gestionar implementaciones → editar la existente (icono del lápiz) →
 *      Versión: Nueva → Implementar.
 *        - Ejecutar como: Yo
 *        - Quién tiene acceso: CUALQUIER PERSONA   <-- indispensable, si no la PWA recibe 401
 *      Hay que crear versión NUEVA: la implementación sirve la versión con la que se publicó,
 *      así que guardar el código no basta.
 *      Editar la implementación existente CONSERVA la URL /exec que la PWA ya tiene. Si creas
 *      una implementación NUEVA, la URL cambia y hay que actualizar VITE_APPS_SCRIPT_URL en
 *      el .env del proyecto (lo lee src/services/config.ts).
 *
 * Dos documentos, como en la versión anterior:
 *   - Catálogos (Clientes / Materiales / Educadores): se LEEN de SHEET_DB_ID.
 *   - Visitas: se ESCRIBEN en el documento al que está pegado este script.
 *
 * Modelo de captura: cuatro pestañas nuevas.
 *   VISITAS (padre)                -> una fila por cada (visita x sector), con check-in/out.
 *   ACTIVIDADES (hija)             -> una fila por actividad, ligada al padre por id_padre.
 *   MATERIALES_CAPTURADOS (nieta)  -> una fila por material, ligada a la actividad por id_actividad.
 *   EVENTOS                        -> bitácora auditable, una fila por evento de negocio.
 *
 * Todas las escrituras son UPSERT por id: la PWA reenvía la misma visita cada vez que se
 * edita (se agenda, se ejecuta, se completa), así que insertar a ciegas duplicaría filas.
 * Por eso ya no se usa appendRow ni getActiveSheet() como antes.
 */

// ---------- CONFIGURACIÓN ----------

// Documento con los catálogos. Es OTRO archivo distinto al de las visitas.
const SHEET_DB_ID = '1g_vhnyt14oCrn8t21qPN-Jjs3r37ox1nhLAcXFjCoxk';

// Documento donde se escriben las visitas.
// '' = el documento al que está pegado este script (el comportamiento de antes).
// Si algún día el script deja de estar pegado a una hoja, pon aquí su ID.
const SHEET_VISITAS_ID = '1_HjRYIje0_yNMK3s3ACAxMG0rgOjHeSaWpJBX4u8Duc';

// Catálogos: pestaña y nombre de la columna a leer (si no se encuentra, se usa la col. A).
const HOJA_CLIENTES = 'Clientes';
const COL_CLIENTE = 'N° Cliente y Razon Social';
// La Zona de la visita no la escribe el educador: sale de esta columna, por cliente.
const COL_GPO_VENDEDORES = 'Gpo. vendedores';
const COL_GRUPO_CLIENTE = 'Grupo Cliente';

// El Ejecutivo (a quién le reporta la zona) sale de otra pestaña, buscando la Zona del
// cliente en su columna "Zona" y devolviendo su columna "Ejecutivo". Dos tablas, un solo
// salto —Cliente → Zona → Ejecutivo— para no repetir el nombre del ejecutivo en cada cliente.
const HOJA_EJECUTIVOS = 'Ejecutivos';
const COL_ZONA_EJECUTIVO = 'Zona';
const COL_EJECUTIVO = 'Ejecutivo';

// Los sectores NO tienen pestaña propia: salen de los materiales, deduplicados.
const HOJA_MATERIALES = 'Materiales';
const COL_SECTOR = 'Descr. Sector';
// El grupo de artículo de Estrategias sale de la misma pestaña, por la misma razón: es la
// familia comercial del producto, y esa sola vive en "Materiales", no en un catálogo aparte.
const COL_GRUPO_ARTICULO = 'Descr. Grupo de Art.';

// Educadores: col. A = nombre, col. B = correo.
const HOJA_EDUCADORES = 'Educadores';

// Pestañas de captura. Se crean solas con sus encabezados si no existen.
const HOJA_VISITAS = 'Visitas';
const HOJA_ACTIVIDADES = 'Actividades';
const HOJA_MATERIALES_CAPTURA = 'Materiales_Capturados';
const HOJA_EVENTOS = 'Eventos';
const HOJA_COMENTARIOS = 'Comentarios';
const HOJA_REVISIONES = 'Revisiones';
const HOJA_ESTRATEGIAS = 'Estrategias';
const HOJA_PENDIENTES = 'Pendientes';

// Catálogo de materiales que lee el buscador de la app (filtrado por sector).
const COL_MATERIAL = 'Material y Nombre';

// Carpeta raíz de las evidencias. Dentro, el script crea una subcarpeta por cliente.
//
// DÉJALO VACÍO. Con el permiso "drive.file" el script solo alcanza los archivos que él mismo
// crea: si pones aquí el id de una carpeta hecha a mano (como "Evidencias") no podrá abrirla.
// La crea sola la primera vez; luego TÚ la mueves dentro de "Evidencias" y listo (ver el
// paso 4d de arriba).
//
// Solo tiene sentido llenarlo si vuelves al permiso "drive" completo.
const CARPETA_EVIDENCIAS_ID = '1cMtdFG2lNFYa_Q3HqdqFGmrHV_DIRDbq';

// Nombre de la carpeta que crea el script la primera vez.
const NOMBRE_CARPETA_EVIDENCIAS = 'Evidencias Visitas';

// Donde se guarda el id de esa carpeta, para no depender de buscarla por nombre.
const PROP_CARPETA = 'CARPETA_EVIDENCIAS_ID';

// Prefijo de las propiedades que recuerdan la subcarpeta de cada cliente.
const PROP_CLIENTE = 'CARPETA_CLIENTE_';

// Catálogos nuevos. Si las pestañas no existen, la PWA usa sus valores por defecto.
const HOJA_TIPOS = 'TiposActividad';
const HOJA_ORIGENES = 'Origenes';
const HOJA_ADMINS = 'Admins';
const HOJA_AREAS = 'Areas';
const HOJA_UNIDADES = 'Unidades';
const HOJA_TIPOS_EVIDENCIA = 'TiposEvidencia';
const HOJA_TEMAS = 'Temas';

// Sectores que Administración decidió NO ofrecer. Se guarda la lista de EXCLUIDOS y no la de
// activos a propósito: los sectores salen de la hoja de Materiales, que cambia sola cuando
// Comercial da de alta producto. Guardando los activos, cada sector nuevo nacería invisible
// hasta que alguien se acordara de encenderlo; guardando los ocultos, nace disponible.
const HOJA_SECTORES_OCULTOS = 'SectoresOcultos';

// Un renglón por (tipo, campo): qué pide cada tipo de actividad. Es la tabla que arma los
// formularios de la PWA. Se guarda así —y no como JSON en una celda— para que siga siendo
// legible y editable a mano desde la hoja, como el resto de los catálogos.
const HOJA_CAMPOS = 'CamposActividad';
const HOJA_CAMPOS_FORMULARIOS = 'CamposFormularios';
const HOJA_REGLAS_CAPTURA = 'ReglasCaptura';

// ---------- IDENTIDAD (Google Sign-In) ----------
//
// La PWA manda el id_token que le dio Google Identity Services en cada escritura. Confiar en
// el correo que MANDA EL CLIENTE sería aceptar la palabra de quien sea: cualquiera con las
// herramientas de desarrollador puede escribir el JSON que quiera. Este script llama a Google
// para que verifique la firma y devuelva los datos ya validados — es la app la que no confía,
// no el usuario.

// El mismo Client ID configurado en js/auth.js. Si no coincide con el "aud" del token, alguien
// mandó un token de OTRA aplicación.
const CLIENT_ID = '698264876096-frdrrbq27f73e3ue5rngm9g6berj85rq.apps.googleusercontent.com';

// Solo cuentas de este dominio pueden escribir. Déjalo vacío ('') para aceptar cualquier
// cuenta de Google verificada (no recomendado fuera de pruebas).
const DOMINIO_PERMITIDO = 'degasa.com';

// El rol de administrador vive en Supabase (tabla pdt_admins, vista solo a través de este RPC
// que expone nada más un booleano por correo). El resto de la sincronización —visitas,
// actividades, materiales, eventos, catálogos— se queda igual, en Sheets.
const SUPABASE_URL = 'https://fiplfsuhsqibzrpvjvbx.supabase.co';

/**
 * Clave de SERVICIO de Supabase. NO se escribe aquí: vive en las propiedades del proyecto.
 *
 *   Configuración del proyecto → Propiedades del script → Agregar
 *   Propiedad: SUPABASE_SERVICE_KEY
 *   Valor:     la "service_role secret" del panel de Supabase (Settings → API)
 *
 * Va en el servidor y no en la PWA porque el service_role SALTA las políticas de seguridad
 * por fila. Si viajara en el bundle de la app, cualquiera podría leer las visitas de
 * cualquier educador. Apps Script sí puede guardarla: nadie ve su código.
 *
 * Si la propiedad no está, el espejo simplemente no se escribe y la app sigue funcionando
 * igual que antes contra Sheets. El espejo es un extra, no un requisito.
 */
const PROP_SUPABASE_KEY = 'SUPABASE_SERVICE_KEY';

function claveServicioSupabase() {
    return PropertiesService.getScriptProperties().getProperty(PROP_SUPABASE_KEY) || '';
}

/**
 * Llama a una función de Postgres. Devuelve el JSON o null si algo falló.
 *
 * NUNCA lanza: el espejo no puede tumbar una sincronización. Si Supabase no responde, la
 * visita ya quedó en Sheets —que es la fuente operativa— y el espejo se pone al día en el
 * siguiente envío, porque la PWA reenvía toda visita que siga marcada como no sincronizada.
 */
function supabaseRPC(funcion, carga) {
    var clave = claveServicioSupabase();
    if (!clave) return null;

    try {
        var resp = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + funcion, {
            method: 'post',
            contentType: 'application/json',
            headers: { apikey: clave, Authorization: 'Bearer ' + clave },
            payload: JSON.stringify(carga),
            muteHttpExceptions: true
        });
        if (resp.getResponseCode() !== 200) {
            Logger.log('Supabase %s respondió %s: %s',
                       funcion, resp.getResponseCode(), resp.getContentText());
            return null;
        }
        return JSON.parse(resp.getContentText());
    } catch (err) {
        Logger.log('Supabase %s falló: %s', funcion, err);
        return null;
    }
}

/**
 * Como `supabaseRPC`, pero DEVUELVE EL ERROR en vez de tragárselo.
 *
 * `supabaseRPC` calla a propósito: la visita ya quedó en Sheets, así que un Supabase caído no
 * puede tumbar una captura y el espejo se pone al día en el siguiente envío. Ese razonamiento
 * depende por completo de que exista una copia en la hoja.
 *
 * Los roles no tienen esa copia: viven SOLO en Postgres, porque una hoja no puede sostener
 * herencia entre roles ni impedir que se conceda una capacidad inexistente. Sin red debajo,
 * callar el fallo sería lo peor que se puede hacer — el administrador vería «guardado», nada
 * habría cambiado, y el registro de permisos diría una cosa mientras la aplicación hace otra.
 *
 * Además, aquí el mensaje de Postgres ES la respuesta útil: «ese cambio dejaría la instalación
 * sin ningún administrador» es exactamente lo que hay que enseñar en pantalla, y `supabaseRPC`
 * lo convertiría en un `null` mudo.
 *
 * Devuelve { ok, datos, error }.
 */
function supabaseRPCEstricto(funcion, carga) {
    var clave = claveServicioSupabase();
    if (!clave) {
        return { ok: false, error: 'Supabase no está configurado en este script (falta '
                                 + PROP_SUPABASE_KEY + ').' };
    }

    try {
        var resp = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + funcion, {
            method: 'post',
            contentType: 'application/json',
            headers: { apikey: clave, Authorization: 'Bearer ' + clave },
            payload: JSON.stringify(carga),
            muteHttpExceptions: true
        });

        var texto = resp.getContentText();
        if (resp.getResponseCode() !== 200) {
            // Postgres manda su `raise exception` en `message`. Es un texto escrito para que
            // lo lea una persona, así que se pasa tal cual en vez de resumirlo.
            var detalle = texto;
            try { detalle = JSON.parse(texto).message || texto; } catch (e) {}
            return { ok: false, error: detalle };
        }
        return { ok: true, datos: JSON.parse(texto) };
    } catch (err) {
        return { ok: false, error: String(err) };
    }
}
// Clave ANÓNIMA. Es pública por diseño (la misma que trae `.env` como VITE_SUPABASE_ANON_KEY):
// lo que protege los datos son las políticas de la base, no esconder esta cadena.
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZpcGxmc3Voc3FpYnpycHZqdmJ4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQyODAyNjgsImV4cCI6MjA4OTg1NjI2OH0.YG3Fk8XJ_n9PGIYUHtoiy-MJNuWqJTsFBwooKnt1X5s';

/**
 * Columnas de captura — modelo v4.
 *
 * OJO si vienes de la versión anterior (v3): cambiaron otra vez. Ya no hay `solicitado_por`
 * (no existe en v4), y entran check-in/check-out con GPS, dirección aproximada y permanencia.
 * `Actividades` pierde el texto libre y `materiales`/`folio`/`gerente`: el detalle ahora es
 * tipo + área visitada + contacto, y los materiales viven en su propia pestaña.
 *
 * Las pestañas viejas NO se migran solas —tienen otro orden de columnas— así que hay que
 * renombrarlas a "*_anterior" y dejar que el script cree las nuevas. El error que verás te lo
 * dice con nombre y apellido.
 */
const ENCABEZADOS_VISITAS = [
    'id_padre', 'id_visita', 'educador', 'correo', 'cliente', 'hospital',
    'dia', 'hora_inicio', 'hora_fin', 'sector', 'objetivo', 'origen',
    'estado', 'motivo_cancelacion',
    'checkin_momento', 'checkin_lat', 'checkin_lng', 'checkin_precision_m', 'checkin_direccion',
    'checkin_usuario', 'checkin_dispositivo', 'checkin_sin_ubicacion',
    'checkout_momento', 'checkout_lat', 'checkout_lng', 'checkout_precision_m', 'checkout_direccion',
    'checkout_usuario', 'checkout_sin_ubicacion',
    'permanencia_min', 'reagendas', 'actualizado',
    // Se agregan AL FINAL, nunca junto a la columna con la que se leen. `obtenerHoja` exige
    // que las columnas ya existentes coincidan en nombre Y posición: meter una en medio haría
    // tronar la sincronización de todas las hojas que ya están en producción.
    'solicitado_por', 'sector_guardado_momento', 'sector_guardado_usuario',
    'zona', 'ejecutivo', 'notas', 'id_estrategia',
    // 'tipo' distingue una visita a cliente de tiempo administrativo o un evento; 'motivo' es
    // lo que dice qué es cuando 'tipo' no es 'cliente' (cliente/hospital no aplican ahí).
    'tipo', 'motivo',
    // 'es_prospecto': el nombre en 'cliente' es texto libre, no del catálogo — alguien que
    // todavía no está dado de alta pero al que ya se le puede visitar.
    'es_prospecto',
    // El id del evento espejo en Google Calendar. Sin esta columna el vínculo solo vivía en el
    // localStorage de UN dispositivo: al re-sincronizar en otro, `adoptarVisitasPropias`
    // reemplazaba la visita entera y lo borraba, y el segundo dispositivo creaba un evento
    // duplicado en vez de reconocer el que ya existía.
    'calendar_event_id',
    // true = el sector venía en el plan (agenda/Estrategia); false/vacío = se agregó sobre la
    // marcha, incluido desde "Subir Actividad" como sector trabajado sin haber sido programado.
    'sector_programado',
    // Todas las estrategias que avanza la visita, separadas por "; ". `id_estrategia` sigue con la
    // primera. Al final, como siempre: `obtenerHoja` solo tolera columnas nuevas al final.
    'ids_estrategias',
    // CUÁNDO se generó el registro de la visita (fecha de captura): distinta de 'fecha' (el día de
    // la visita) y de la fecha del documento de cada actividad.
    'visita_creada'
];

const ENCABEZADOS_ACTIVIDADES = [
    'id_actividad', 'id_padre', 'id_visita', 'sector', 'tipo', 'area_visitada',
    'contacto_nombre', 'contacto_cargo', 'contacto_servicio',
    'evidencia_url', 'evidencia_estado', 'creada', 'actualizado',
    // El sello de guardado. La PWA solo manda actividades selladas, así que estas tres nunca
    // deberían llegar vacías; si alguna lo está, esa fila viene de datos migrados.
    'guardada_momento', 'guardada_usuario', 'guardada_dispositivo',
    // Solo tipo "Seguimiento" (por defecto): igual que la evidencia, obligatorio pero puede
    // llegar vacío al sellar y llenarse en un sync posterior.
    'resultado_seguimiento',
    // Solo cuando "Subir Actividad" la aplicó a más de un sector: TODOS los sectores que
    // cubre (incluido el de la columna 'sector'), separados por coma — igual que 'origen'.
    // Vacío = actividad normal de un solo sector, el de la columna 'sector' de siempre.
    'sectores_multiples',
    // La fecha del DOCUMENTO que respalda la actividad (se pregunta al subir la evidencia) y cuándo
    // se adjuntó el archivo. Antes la fecha del documento no llegaba a la hoja.
    'fecha_documento', 'evidencia_adjuntada'
];

const ENCABEZADOS_MATERIALES_CAPTURA = [
    'id_material', 'id_actividad', 'id_padre', 'id_visita', 'sector',
    'material', 'cantidad', 'unidad', 'origen', 'actualizado',
    // Cuándo se capturó el material (fecha de registro).
    'creado'
];

// Un comentario es inmutable: se inserta y no se vuelve a tocar. Las columnas guardan a qué
// se refiere (ámbito + id) y también cliente/hospital, para poder responder "¿qué se ha dicho
// de este hospital?" sin recorrer el árbol completo de visitas.
const ENCABEZADOS_COMENTARIOS = [
    'id', 'momento', 'ambito', 'id_ambito', 'id_visita',
    'cliente', 'hospital', 'usuario', 'usuario_correo', 'texto', 'actualizado'
];

// Auditoría de revisiones. Se escribe también en Sheets —no solo en Supabase— porque la
// hoja sigue siendo la capa operativa: quien audita hoy lo hace ahí.
const ENCABEZADOS_REVISIONES = [
    'id', 'momento', 'flujo', 'ambito', 'id_ambito', 'id_visita',
    'educador_correo', 'resultado', 'observaciones',
    'revisor', 'revisor_correo', 'actualizado'
];

// Cliente × Sector × Grupo de Artículo. Cualquier educador o gerente la escribe y la corrige,
// así que es upsert por id como Visitas/Actividades, no append como Comentarios — no hay un
// dueño único cuyo cambio "pisar" sería un error.
const ENCABEZADOS_ESTRATEGIAS = [
    'id', 'cliente', 'sector', 'grupo_articulo', 'etapa',
    'proyecto', 'productos', 'observaciones',
    'actualizado', 'actualizado_por', 'actualizado_correo',
    'tipo_estrategia'
];

// Copia de respaldo de los pendientes (la fuente es Supabase: pdt_pendientes).
const ENCABEZADOS_PENDIENTES = [
    'id', 'id_visita', 'cliente', 'hospital', 'descripcion', 'estado',
    'creado_por', 'creado_correo', 'creado_en', 'resuelto_en', 'resuelto_por', 'resuelto_correo'
];

const ENCABEZADOS_EVENTOS = [
    'id', 'tipo', 'momento', 'id_visita', 'cliente', 'hospital',
    'educador', 'educador_correo', 'dispositivo', 'datos', 'actualizado'
];

// ---------- ENTRADA HTTP ----------

function doGet(e) {
    try {
        var fresco = !!(e && e.parameter && e.parameter.fresco);
        if (!fresco) {
            var guardado = leerCacheCatalogo();
            if (guardado) return ContentService.createTextOutput(guardado).setMimeType(ContentService.MimeType.JSON);
        }

        var db = SpreadsheetApp.openById(SHEET_DB_ID);
        var salida = {};
        var faltantes = [];
        // Cada sección por separado: si una hoja o Supabase fallan, el resto del catálogo llega
        // igual y la PWA conserva lo que ya tenía de la que falló.
        var seccion = function (nombre, leer) {
            try { salida[nombre] = leer(); }
            catch (err) { faltantes.push(nombre); console.error('Catálogo "' + nombre + '": ' + err); }
        };

        seccion('educadores', function () { return leerEducadores(db); });
        seccion('sectores', function () { return leerSectores(db); });
        seccion('grupos_articulo', function () { return leerGruposArticulo(db); });
        seccion('clientes', function () { return leerClientes(db); });
        seccion('clientes_zona', function () { return leerClientesZona(db); });
        seccion('clientes_grupo', function () { return leerClientesGrupo(db); });
        seccion('ejecutivos', function () { return leerEjecutivos(db); });
        // Si estas pestañas no existen todavía, van vacías y la PWA usa sus valores
        // por defecto: la app funciona desde el primer día, sin configurar nada.
        seccion('tipos_actividad', function () { return leerTipos(); });
        seccion('origenes', function () { return leerOrigenes(db); });
        seccion('areas', function () { return leerAreas(db); });
        seccion('unidades', function () { return leerUnidades(db); });
        seccion('tipos_evidencia', function () { return leerTiposEvidencia(db); });
        seccion('sectores_ocultos', function () { return leerSectoresOcultos(db); });
        seccion('admins', function () { return leerAdmins(db); });
        seccion('materiales', function () { return leerMateriales(db); });
        seccion('temas', function () { return leerTemas(db); });
        // Modo (obligatorio/opcional/oculto) de cada campo de Visita, Sector y Estrategia.
        // `null` mientras nadie haya guardado: la PWA lo usa para saber que aún rigen los
        // valores heredados.
        seccion('formularios', function () { return leerCamposFormularios(db); });
        // Reglas ajustables (dígitos/caracteres mínimos del origen del material). `null` sin configurar.
        seccion('reglas_captura', function () { return leerReglasCaptura(db); });
        // Catálogos de Estrategia viven en Supabase (pdt_estrategia_tipos/pdt_etapas), no
        // en esta hoja — se administran desde Administración, pero cualquiera necesita
        // verlos para elegir "Estrategia"/"Etapa" al capturar. Solo los activos, en orden.
        seccion('estrategia_tipos', leerCatalogoEstrategiaTipos);
        seccion('etapas_estrategia', leerCatalogoEtapas);
        seccion('estatus_estrategia', leerCatalogoEstatus);

        if (faltantes.length) salida.faltantes = faltantes;
        var texto = JSON.stringify(salida);
        // Una respuesta incompleta no se guarda: el siguiente intento debe volver a leer.
        if (!faltantes.length) guardarCacheCatalogo(texto);
        return ContentService.createTextOutput(texto).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
        return json({ status: 'error', message: String(err) });
    }
}

// ---------- CACHÉ DEL CATÁLOGO ----------
// Armarlo abre ~15 hojas; con la caché, todos los dispositivos comparten una sola lectura. Un
// cambio hecho a mano en las hojas tarda como mucho TTL_CATALOGO_SEG en verse. CacheService
// admite ~100 KB por llave, así que se guarda en trozos.

const LLAVE_CATALOGO = 'cat_';
const TTL_CATALOGO_SEG = 300;
const TROZO_CATALOGO = 30000;
const ACCIONES_QUE_CAMBIAN_CATALOGO = ['guardarCatalogosAdmin', 'guardarEstrategiaTipos', 'guardarEtapas'];

function leerCacheCatalogo() {
    try {
        var cache = CacheService.getScriptCache();
        var total = Number(cache.get(LLAVE_CATALOGO + 'n'));
        if (!total) return null;
        var llaves = [];
        for (var i = 0; i < total; i++) llaves.push(LLAVE_CATALOGO + i);
        var trozos = cache.getAll(llaves);
        var texto = '';
        for (var j = 0; j < total; j++) {
            if (!trozos[llaves[j]]) return null;
            texto += trozos[llaves[j]];
        }
        JSON.parse(texto); // trozos de dos generaciones distintas no deben salir
        return texto;
    } catch (err) {
        return null;
    }
}

function guardarCacheCatalogo(texto) {
    try {
        var partes = {};
        var total = 0;
        for (var i = 0; i < texto.length; i += TROZO_CATALOGO) {
            partes[LLAVE_CATALOGO + total++] = texto.substring(i, i + TROZO_CATALOGO);
        }
        partes[LLAVE_CATALOGO + 'n'] = String(total);
        CacheService.getScriptCache().putAll(partes, TTL_CATALOGO_SEG);
    } catch (err) {
        console.error('No se pudo guardar la caché del catálogo: ' + err);
    }
}

function olvidarCacheCatalogo() {
    CacheService.getScriptCache().remove(LLAVE_CATALOGO + 'n');
}

// Todas las escrituras requieren identidad verificada. Antes esto era anónimo por diseño
// (el webapp es "CUALQUIER PERSONA" para que la PWA no necesite un OAuth propio); ahora la
// identidad viaja en el body en vez de en el webapp, y este script la valida él mismo.
var ACCIONES_CON_IDENTIDAD = ['guardarVisitas', 'subirEvidencia', 'guardarEventos',
                              'guardarCatalogosAdmin', 'guardarComentarios',
                              'leerVisitasEquipo', 'guardarRevisiones', 'leerRevisiones',
                              'leerRBAC', 'guardarRoles', 'guardarUsuarios',
                              'leerFlujos', 'guardarFlujos',
                              'guardarEstrategias', 'leerEstrategias',
                              'leerCatalogosEstrategiaAdmin', 'guardarEstrategiaTipos', 'guardarEtapas',
                              'leerTerritorios', 'guardarTerritorios',
                              'leerReporteActividades', 'leerDetalleActividades',
                              'leerGerenteSector', 'guardarGerenteSector',
                              'leerHistoricoActividades', 'leerHistoricoPlanTrabajo',
                              'guardarCompromisosCalendar', 'leerCompromisosCalendarEquipo',
                              'calendarToken', 'cerrarSesionGoogle'];

// Acciones de solo LECTURA: no tocan ninguna hoja, así que no necesitan turnarse detrás del
// candado global. Antes SÍ lo hacían —un `waitLock` compartido con las escrituras— y eso
// significaba que una subida de evidencia grande (base64, puede tardar varios segundos)
// bloqueaba hasta 30s la lectura de "Mi día"/Calendario de TODO el equipo, no solo de quien
// subía. Separarlas es lo que de verdad resuelve la lentitud, más que el tamaño del payload.
var ACCIONES_DE_LECTURA = ['leerVisitasEquipo', 'leerRevisiones', 'leerRBAC', 'leerFlujos', 'leerEstrategias', 'leerTerritorios', 'leerReporteActividades', 'leerDetalleActividades', 'leerGerenteSector', 'leerHistoricoActividades', 'leerHistoricoPlanTrabajo', 'leerCompromisosCalendarEquipo'];

// Acciones que NO escriben en ninguna hoja de cálculo (solo hablan con Google o Supabase), así que
// tampoco necesitan turnarse detrás del candado global. Antes el login (`canjearCodigoGoogle`) y
// el token de Calendar esperaban hasta 30 s detrás de cualquier escritura de cualquier usuario:
// por eso entrar se sentía lento y la subida de compromisos de Calendar agotaba el tiempo.
var ACCIONES_SIN_CANDADO = ['canjearCodigoGoogle', 'calendarToken', 'cerrarSesionGoogle',
                            'guardarCompromisosCalendar'];

function doPost(e) {
    var lock = null;
    try {
        // La PWA manda Content-Type: text/plain para evitar el preflight OPTIONS,
        // que Apps Script no sabe responder. Por eso el body llega crudo aquí.
        var body = JSON.parse(e.postData.contents);
        var esLectura = ACCIONES_DE_LECTURA.indexOf(body.action) !== -1
            || ACCIONES_SIN_CANDADO.indexOf(body.action) !== -1;
        if (!esLectura) {
            lock = LockService.getScriptLock();
            lock.waitLock(30000);
        }

        var identidad = null;
        if (ACCIONES_CON_IDENTIDAD.indexOf(body.action) !== -1) {
            identidad = resolverIdentidad(body);
            if (!identidad.ok) return json({ status: 'error', message: identidad.error });
        }

        if (ACCIONES_QUE_CAMBIAN_CATALOGO.indexOf(body.action) !== -1) olvidarCacheCatalogo();

        switch (body.action) {
            case 'canjearCodigoGoogle':
                return json(canjearCodigoGoogle(body));
            case 'calendarToken':
                return json(calendarToken(body, identidad));
            case 'cerrarSesionGoogle':
                return json(cerrarSesionGoogle(body, identidad));
            case 'guardarVisitas':
                return json(guardarVisitas(body.visitas || [], identidad));
            case 'subirEvidencia':
                return json(subirEvidencia(body));
            case 'guardarEventos':
                return json(guardarEventos(body.eventos || [], identidad));
            case 'leerVisitasEquipo':
                return json(leerVisitasEquipo(body, identidad));
            case 'guardarRevisiones':
                return json(guardarRevisiones(body.revisiones || [], identidad));
            case 'leerRevisiones':
                return json(leerRevisiones(identidad));
            case 'guardarComentarios':
                return json(guardarComentarios(body.comentarios || [], identidad));
            case 'guardarCatalogosAdmin':
                return json(guardarCatalogosAdmin(body, identidad));
            case 'leerRBAC':
                return json(leerRBAC(identidad));
            case 'guardarRoles':
                return json(guardarRoles(body, identidad));
            case 'guardarUsuarios':
                return json(guardarUsuarios(body, identidad));
            case 'leerFlujos':
                return json(leerFlujos(identidad));
            case 'guardarFlujos':
                return json(guardarFlujos(body, identidad));
            case 'guardarEstrategias':
                return json(guardarEstrategias(body.estrategias || [], identidad));
            case 'leerEstrategias':
                return json(leerEstrategias());
            case 'leerCatalogosEstrategiaAdmin':
                return json(leerCatalogosEstrategiaAdmin(identidad));
            case 'guardarEstrategiaTipos':
                return json(guardarEstrategiaTipos(body, identidad));
            case 'guardarEtapas':
                return json(guardarEtapas(body, identidad));
            case 'leerTerritorios':
                return json(leerTerritorios(identidad));
            case 'guardarTerritorios':
                return json(guardarTerritorios(body, identidad));
            case 'leerReporteActividades':
                return json(leerReporteActividades(body, identidad));
            case 'leerDetalleActividades':
                return json(leerDetalleActividades(body, identidad));
            case 'leerGerenteSector':
                return json(leerGerenteSector(identidad));
            case 'leerHistoricoActividades':
                return json(leerHistoricoActividades(body, identidad));
            case 'leerHistoricoPlanTrabajo':
                return json(leerHistoricoPlanTrabajo(body, identidad));
            case 'guardarGerenteSector':
                return json(guardarGerenteSector(body, identidad));
            case 'guardarCompromisosCalendar':
                return json(guardarCompromisosCalendar(body, identidad));
            case 'leerCompromisosCalendarEquipo':
                return json(leerCompromisosCalendarEquipo(body, identidad));
            default:
                return json({ status: 'error', message: 'action desconocida: ' + body.action });
        }
    } catch (err) {
        return json({ status: 'error', message: String(err) });
    } finally {
        if (body && ACCIONES_QUE_CAMBIAN_CATALOGO.indexOf(body.action) !== -1) olvidarCacheCatalogo();
        if (lock) lock.releaseLock();
    }
}

/**
 * Le pide a Google que verifique el id_token: firma, expiración y a quién pertenece.
 * Es más simple que validar la firma RS256 a mano (Apps Script no trae una librería de
 * criptografía lista para eso) y es el propio método que documenta Google para volúmenes
 * bajos como este. Nunca deja pasar nada sin marcar 'ok: true' explícitamente.
 */
function verificarIdentidad(idToken) {
    if (!idToken) return { ok: false, error: 'Sesión no encontrada. Vuelve a iniciar sesión.' };

    var resp;
    try {
        resp = UrlFetchApp.fetch(
            'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
            { muteHttpExceptions: true }
        );
    } catch (err) {
        return { ok: false, error: 'No se pudo verificar la sesión: ' + err };
    }

    if (resp.getResponseCode() !== 200) {
        return { ok: false, error: 'Tu sesión expiró. Vuelve a iniciar sesión.' };
    }

    var datos = JSON.parse(resp.getContentText());
    if (datos.aud !== CLIENT_ID) return { ok: false, error: 'Token de otra aplicación.' };
    if (String(datos.email_verified) !== 'true') {
        return { ok: false, error: 'Tu correo no está verificado por Google.' };
    }

    var correo = String(datos.email || '').toLowerCase();
    var dominio = correo.slice(correo.indexOf('@') + 1);
    if (DOMINIO_PERMITIDO && dominio !== DOMINIO_PERMITIDO) {
        return { ok: false, error: 'Solo cuentas @' + DOMINIO_PERMITIDO + ' pueden usar esta app.' };
    }

    return { ok: true, correo: correo, nombre: datos.name || correo, foto: datos.picture || '' };
}

function json(obj) {
    return ContentService
        .createTextOutput(JSON.stringify(obj))
        .setMimeType(ContentService.MimeType.JSON);
}

// ---------- SESIÓN PROPIA + REFRESH TOKEN DE GOOGLE (una vez por cuenta, no por dispositivo) ----------
//
// Antes el permiso de Calendar vivía solo en el navegador (flujo implícito de GIS): cada
// dispositivo tenía que pedirlo por su cuenta, y la renovación silenciosa dependía de la cookie
// de sesión de Google en ESE navegador — frágil sobre todo en Safari/iOS.
//
// Ahora el canje de código por tokens pasa por aquí. El REFRESH TOKEN que entrega Google se
// guarda en `pdt_google_credenciales` (Supabase) y nunca sale de este servidor; el navegador solo
// carga un token de sesión propio (`sesion_token`), opaco, que resuelve identidad contra esa
// tabla — ver `resolverIdentidad`. Cualquier dispositivo que inicie sesión con la misma cuenta ya
// tiene el permiso de Calendar, sin volver a pedir nada.

const PROP_GOOGLE_CLIENT_SECRET = 'GOOGLE_CLIENT_SECRET';

function secretoClienteGoogle() {
    return PropertiesService.getScriptProperties().getProperty(PROP_GOOGLE_CLIENT_SECRET) || '';
}

/** Caché (CacheService) que evita ir a Supabase/Google en cada acción: ver `resolverIdentidad` y `calendarToken`. */
const LLAVE_SESION = 'ses_';
const TTL_SESION_SEG = 300;
const LLAVE_TOKEN_CALENDAR = 'gat_';
const MARGEN_TOKEN_SEG = 300; // se renueva 5 min antes de que caduque el access token

/** SHA-256 en hex minúscula — nunca se guarda el token de sesión en claro, solo su huella. */
function huellaSesion(token) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8);
    return bytes.map(function (b) {
        return ('0' + (b & 0xFF).toString(16)).slice(-2);
    }).join('');
}

/** Token de sesión opaco: dos UUID sin separador, suficiente entropía para no adivinarse. */
function generarTokenSesion() {
    return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

/**
 * Identidad para las acciones que YA tienen sesión (todas menos `canjearCodigoGoogle`).
 *
 * Se sigue aceptando `id_token` (el JWT de ~1h de GIS) además del `sesion_token` propio, para
 * que un cliente que todavía no se haya actualizado no se quede sin poder trabajar: el día que
 * TODOS los dispositivos hayan iniciado sesión de nuevo con el flujo nuevo, esa rama deja de
 * usarse pero no hace falta borrarla a propósito.
 */
function resolverIdentidad(body) {
    if (body.sesion_token) {
        // Cada acción autenticada pasa por aquí: sin caché era un RPC (join + posibles UPDATE) por
        // acción. Solo se cachea el éxito y por poco tiempo; `cerrarSesionGoogle` lo invalida.
        var hash = huellaSesion(body.sesion_token);
        var cache = CacheService.getScriptCache();
        var correoCacheado = cache.get(LLAVE_SESION + hash);
        if (correoCacheado) {
            return { ok: true, correo: correoCacheado, nombre: body.nombre || correoCacheado };
        }
        var fila = supabaseRPC('pdt_google_credenciales_por_sesion', { p_sesion_hash: hash });
        if (fila && fila.status === 'ok') {
            try { cache.put(LLAVE_SESION + hash, fila.correo, TTL_SESION_SEG); } catch (err) { /* sin caché sigue funcionando */ }
            return { ok: true, correo: fila.correo, nombre: body.nombre || fila.correo };
        }
        return { ok: false, error: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.' };
    }
    return verificarIdentidad(body.id_token);
}

/**
 * Primer login: canjea el `code` que entregó `initCodeClient` (modo popup, `redirect_uri:
 * 'postmessage'`) por un `access_token` Y un `refresh_token` de Google — este último solo llega
 * en el consentimiento inicial, por eso `pdt_google_credenciales_guardar` nunca lo pisa con vacío.
 *
 * Sin identidad previa: es justo lo que la crea. La identidad de la cuenta sale del `id_token`
 * que Google devuelve en el mismo canje, verificado con las mismas reglas que ya usa
 * `verificarIdentidad` (aud, expiración, correo verificado, dominio).
 */
function canjearCodigoGoogle(body) {
    var secreto = secretoClienteGoogle();
    if (!secreto) {
        return { status: 'error', message: 'Falta configurar ' + PROP_GOOGLE_CLIENT_SECRET + ' en el script.' };
    }
    if (!body.code) return { status: 'error', message: 'Falta el código de Google.' };

    // El `code` es de UN SOLO USO. Si el navegador no recibió la respuesta (red, arranque en frío)
    // y reintenta con el mismo código, Google respondería `invalid_grant` ("Bad Request") aunque
    // el primer intento sí funcionó. Se guarda la respuesta unos minutos y se devuelve tal cual.
    var cache = CacheService.getScriptCache();
    var llaveCanje = 'canje_' + huellaSesion(String(body.code));
    var previo = cache.get(llaveCanje);
    if (previo) {
        try {
            var r = JSON.parse(previo);
            var transcurrido = Math.floor((Date.now() - r._t) / 1000);
            r.expira_en = Math.max(0, Number(r.expira_en || 0) - transcurrido);
            delete r._t;
            return r;
        } catch (err) { /* caché ilegible: se canjea de nuevo */ }
    }

    var resp;
    try {
        resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
            method: 'post',
            payload: {
                code: body.code,
                client_id: CLIENT_ID,
                client_secret: secreto,
                redirect_uri: 'postmessage',
                grant_type: 'authorization_code'
            },
            muteHttpExceptions: true
        });
    } catch (err) {
        return { status: 'error', message: 'No se pudo contactar a Google: ' + err };
    }

    var datos = JSON.parse(resp.getContentText());
    if (resp.getResponseCode() !== 200) {
        return { status: 'error', message: datos.error_description || datos.error || 'Google rechazó el código.' };
    }

    // El id_token viene DIRECTO del endpoint de tokens de Google por HTTPS en este mismo canje:
    // no hace falta una segunda ida a `tokeninfo` para comprobar su firma, solo sus campos.
    var identidad = identidadDeIdTokenDeCanje(datos.id_token);
    if (!identidad.ok) return { status: 'error', message: identidad.error };

    var sesionToken = generarTokenSesion();
    var guardado = supabaseRPC('pdt_google_credenciales_guardar', {
        p_correo: identidad.correo,
        p_refresh_token: datos.refresh_token || null,
        p_scopes: datos.scope || '',
        p_sesion_hash: huellaSesion(sesionToken)
    });
    if (guardado === null) {
        return { status: 'error', message: 'No se pudo guardar la conexión con Google. Intenta de nuevo.' };
    }

    var respuesta = {
        status: 'ok',
        sesion_token: sesionToken,
        correo: identidad.correo,
        nombre: identidad.nombre,
        foto: identidad.foto || '',
        access_token: datos.access_token,
        expira_en: datos.expires_in
    };

    try {
        cache.put(llaveCanje, JSON.stringify(Object.assign({ _t: Date.now() }, respuesta)), 600);
    } catch (err) { /* sin caché el login funciona igual; solo se pierde la idempotencia */ }

    return respuesta;
}

/**
 * Identidad a partir del id_token que Google acaba de entregar en el canje del `code`.
 *
 * Mismas reglas que `verificarIdentidad` (aud, correo verificado, dominio) más caducidad y emisor,
 * pero leyendo el payload directamente: el token llegó por HTTPS desde oauth2.googleapis.com, no
 * de un cliente, así que no hay firma que comprobar. NO usar para un id_token que venga del
 * navegador — ese sigue pasando por `verificarIdentidad`.
 */
function identidadDeIdTokenDeCanje(idToken) {
    if (!idToken) return { ok: false, error: 'Google no devolvió identidad.' };

    var datos;
    try {
        var carga = String(idToken).split('.')[1];
        datos = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(carga)).getDataAsString());
    } catch (err) {
        return { ok: false, error: 'La identidad de Google no se pudo leer.' };
    }

    if (datos.aud !== CLIENT_ID) return { ok: false, error: 'Token de otra aplicación.' };
    if (datos.iss !== 'https://accounts.google.com' && datos.iss !== 'accounts.google.com') {
        return { ok: false, error: 'Token de un emisor desconocido.' };
    }
    if (Number(datos.exp) * 1000 < Date.now()) {
        return { ok: false, error: 'Tu sesión expiró. Vuelve a iniciar sesión.' };
    }
    if (String(datos.email_verified) !== 'true') {
        return { ok: false, error: 'Tu correo no está verificado por Google.' };
    }

    var correo = String(datos.email || '').toLowerCase();
    var dominio = correo.slice(correo.indexOf('@') + 1);
    if (DOMINIO_PERMITIDO && dominio !== DOMINIO_PERMITIDO) {
        return { ok: false, error: 'Solo cuentas @' + DOMINIO_PERMITIDO + ' pueden usar esta app.' };
    }

    return { ok: true, correo: correo, nombre: datos.name || correo, foto: datos.picture || '' };
}

/**
 * Cualquier dispositivo, en cualquier momento: canjea el refresh token guardado por un
 * access_token fresco de Calendar. El refresh token NUNCA se devuelve al navegador.
 *
 * Si Google responde `invalid_grant` (contraseña de Google cambiada, acceso revocado a mano en
 * myaccount.google.com, o un admin de Workspace lo revocó), se borra la credencial guardada y se
 * responde `code: 'reautenticar'` — el único caso en el que se vuelve a pedir el permiso.
 */
function calendarToken(body, identidad) {
    var secreto = secretoClienteGoogle();
    if (!secreto) {
        return { status: 'error', message: 'Falta configurar ' + PROP_GOOGLE_CLIENT_SECRET + ' en el script.' };
    }

    // El access_token dura ~1 h: se reutiliza por cuenta (no por dispositivo) hasta poco antes de caducar,
    // en vez de ir a Supabase y canjear con Google en cada llamada.
    var cache = CacheService.getScriptCache();
    var llaveToken = LLAVE_TOKEN_CALENDAR + identidad.correo;
    var guardado = cache.get(llaveToken);
    if (guardado) {
        try {
            var t = JSON.parse(guardado);
            var restante = Math.floor((t.vence - Date.now()) / 1000);
            if (restante > MARGEN_TOKEN_SEG) return { status: 'ok', access_token: t.token, expira_en: restante };
        } catch (err) { /* caché ilegible: se canjea de nuevo */ }
    }

    var fila = supabaseRPC('pdt_google_credenciales_por_sesion', {
        p_sesion_hash: huellaSesion(body.sesion_token || '')
    });
    if (!fila || fila.status !== 'ok' || !fila.refresh_token) {
        return { status: 'error', code: 'reautenticar', message: 'Sin acceso a Google Calendar guardado.' };
    }

    var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
        method: 'post',
        payload: {
            refresh_token: fila.refresh_token,
            client_id: CLIENT_ID,
            client_secret: secreto,
            grant_type: 'refresh_token'
        },
        muteHttpExceptions: true
    });

    var datos = JSON.parse(resp.getContentText());
    if (resp.getResponseCode() !== 200) {
        if (datos.error === 'invalid_grant') {
            cache.remove(llaveToken);
            supabaseRPC('pdt_google_credenciales_olvidar', { p_correo: identidad.correo });
            return { status: 'error', code: 'reautenticar', message: 'Tu acceso a Google cambió. Vuelve a iniciar sesión.' };
        }
        return { status: 'error', message: datos.error_description || datos.error || 'Google no renovó el acceso.' };
    }

    var vida = Number(datos.expires_in || 0);
    if (vida > MARGEN_TOKEN_SEG) {
        try {
            cache.put(llaveToken, JSON.stringify({ token: datos.access_token, vence: Date.now() + vida * 1000 }), vida - MARGEN_TOKEN_SEG);
        } catch (err) { /* sin caché sigue funcionando; solo se pierde el ahorro */ }
    }

    return { status: 'ok', access_token: datos.access_token, expira_en: datos.expires_in };
}

/**
 * Logout explícito de ESTE dispositivo.
 *
 * Solo se borra la sesión de este dispositivo (`pdt_sesion_olvidar`), NO el refresh token
 * de la cuenta: cerrar sesión en la compu no puede quitarle a la misma cuenta, en el
 * celular, un permiso de Google que ella misma concedió. Antes se borraba la fila de la
 * cuenta entera — y con ella el permiso de Calendar de TODOS sus dispositivos—.
 */
function cerrarSesionGoogle(body, identidad) {
    var hash = body.sesion_token ? huellaSesion(body.sesion_token) : '';
    if (hash) {
        CacheService.getScriptCache().remove(LLAVE_SESION + hash); // sin esto la sesión seguiría valiendo hasta 5 min
        supabaseRPC('pdt_sesion_olvidar', { p_sesion_hash: hash });
    }
    return { status: 'ok' };
}

// ---------- CATÁLOGOS ----------
// Se leen del documento SHEET_DB_ID, no del de las visitas.

/** Valores únicos y no vacíos de una columna buscada por su encabezado. */
function leerColumnaUnica(db, nombreHoja, nombreColumna) {
    var hoja = db.getSheetByName(nombreHoja);
    if (!hoja) return [];

    var datos = hoja.getDataRange().getValues();
    if (datos.length < 2) return [];

    var col = datos[0].indexOf(nombreColumna);
    if (col === -1) col = 0; // por si el encabezado cambió de texto

    var vistos = {};
    var salida = [];

    for (var i = 1; i < datos.length; i++) {
        var valor = String(datos[i][col]).trim();
        // El catálogo de clientes trae repetidos; duplicarlos en el datalist no sirve de nada.
        if (valor !== '' && !vistos[valor]) {
            vistos[valor] = true;
            salida.push(valor);
        }
    }
    return salida;
}

function leerClientes(db) {
    return leerColumnaUnica(db, HOJA_CLIENTES, COL_CLIENTE);
}

/**
 * Cliente → Zona. Un objeto, no un arreglo: la PWA lo consulta por el nombre exacto que ya
 * eligió en el combo de Cliente (que sale de esta misma pestaña), así que no hace falta
 * buscar — es una lectura directa por llave.
 */
function leerClientesZona(db) {
    var hoja = db.getSheetByName(HOJA_CLIENTES);
    if (!hoja) return {};

    var datos = hoja.getDataRange().getValues();
    if (datos.length < 2) return {};

    var iCliente = datos[0].indexOf(COL_CLIENTE);
    var iZona = datos[0].indexOf(COL_GPO_VENDEDORES);
    if (iCliente === -1 || iZona === -1) return {};

    var mapa = {};
    for (var i = 1; i < datos.length; i++) {
        var cliente = String(datos[i][iCliente]).trim();
        if (cliente === '') continue;
        mapa[cliente] = String(datos[i][iZona]).trim();
    }
    return mapa;
}

/** Cliente → Grupo Cliente (columna "Grupo Cliente" de la hoja de Clientes). */
function leerClientesGrupo(db) {
    var hoja = db.getSheetByName(HOJA_CLIENTES);
    if (!hoja) return {};

    var datos = hoja.getDataRange().getValues();
    if (datos.length < 2) return {};

    var iCliente = datos[0].indexOf(COL_CLIENTE);
    var iGrupo = datos[0].indexOf(COL_GRUPO_CLIENTE);
    if (iCliente === -1 || iGrupo === -1) return {};

    var mapa = {};
    for (var i = 1; i < datos.length; i++) {
        var cliente = String(datos[i][iCliente]).trim();
        var grupo = String(datos[i][iGrupo]).trim();
        if (cliente === '' || grupo === '') continue;
        mapa[cliente] = grupo;
    }
    return mapa;
}

/** Zona → Ejecutivo. Misma idea: un objeto para consultar directo por la zona ya resuelta. */
function leerEjecutivos(db) {
    var hoja = db.getSheetByName(HOJA_EJECUTIVOS);
    if (!hoja) return {};

    var datos = hoja.getDataRange().getValues();
    if (datos.length < 2) return {};

    var iZona = datos[0].indexOf(COL_ZONA_EJECUTIVO);
    var iEjecutivo = datos[0].indexOf(COL_EJECUTIVO);
    if (iZona === -1 || iEjecutivo === -1) return {};

    var mapa = {};
    for (var i = 1; i < datos.length; i++) {
        var zona = String(datos[i][iZona]).trim();
        if (zona === '') continue;
        mapa[zona] = String(datos[i][iEjecutivo]).trim();
    }
    return mapa;
}

/** Los sectores son las líneas de producto de "Materiales", sin repetir. */
function leerSectores(db) {
    return leerColumnaUnica(db, HOJA_MATERIALES, COL_SECTOR);
}

/** Grupos de artículo (familia comercial): misma pestaña "Materiales", sin repetir. */
function leerGruposArticulo(db) {
    return leerColumnaUnica(db, HOJA_MATERIALES, COL_GRUPO_ARTICULO);
}

/**
 * Catálogo de materiales para el buscador de la app, filtrado por sector.
 * Misma pestaña que `leerSectores` (HOJA_MATERIALES = 'Materiales'), pero aquí se conserva
 * cada fila —no se deduplica— porque cada una es un material distinto.
 */
function leerMateriales(db) {
    var hoja = db.getSheetByName(HOJA_MATERIALES);
    if (!hoja) return [];

    var datos = hoja.getDataRange().getValues();
    if (datos.length < 2) return [];

    var iMaterial = datos[0].indexOf(COL_MATERIAL);
    var iSector = datos[0].indexOf(COL_SECTOR);
    // Columna opcional: si la hoja todavía no la tiene, el material sigue leyéndose igual
    // que antes, solo sin grupo (`gruposDeSector` en catalogos.js cae al catálogo completo).
    var iGrupo = datos[0].indexOf(COL_GRUPO_ARTICULO);
    if (iMaterial === -1 || iSector === -1) return [];

    var salida = [];
    for (var i = 1; i < datos.length; i++) {
        var material = String(datos[i][iMaterial]).trim();
        if (material === '') continue;
        var fila = { material: material, sector: String(datos[i][iSector]).trim() };
        if (iGrupo !== -1) fila.grupo_articulo = String(datos[i][iGrupo]).trim();
        salida.push(fila);
    }
    return salida;
}

/**
 * Tipos de actividad CON SUS REGLAS. No es una lista de textos: cada fila declara qué campos
 * exige, y con eso la app arma el formulario de campo.
 *
 * Pestaña "TiposActividad":
 *   tipo | evidencia | materiales | folio | gerente     (sí/no, x, true, 1… todo cuenta)
 *
 * Se cachea: guardarVisitas la consulta una vez por actividad, y abrir el documento cada
 * vez haría la sincronización lentísima.
 */
var _tiposCache = null;

function leerTipos() {
    if (_tiposCache) return _tiposCache;

    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var hoja = db.getSheetByName(HOJA_TIPOS);
    if (!hoja || hoja.getLastRow() < 2) return (_tiposCache = []);

    var campos = leerCamposActividad(db);

    var datos = hoja.getDataRange().getValues();
    var col = function (nombre) { return datos[0].indexOf(nombre); };
    var iTipo = col('tipo') === -1 ? 0 : col('tipo');
    var iEvid = col('evidencia'), iMat = col('materiales'), iFol = col('folio'), iGer = col('gerente');

    _tiposCache = [];
    for (var i = 1; i < datos.length; i++) {
        var nombre = String(datos[i][iTipo]).trim();
        if (!nombre) continue;
        _tiposCache.push({
            nombre: nombre,
            evidencia: siNo(datos[i][iEvid], true),   // por defecto SÍ pide evidencia
            materiales: siNo(datos[i][iMat], false),
            folio: siNo(datos[i][iFol], false),
            gerente: siNo(datos[i][iGer], false),
            campos: campos[nombre] || {}
        });
    }
    return _tiposCache;
}

/** Acepta lo que la gente escribe de verdad en una hoja: sí, x, TRUE, 1, ✔… */
function siNo(valor, porDefecto) {
    if (valor === undefined || valor === null || valor === '') return porDefecto;
    if (valor === true) return true;
    if (valor === false) return false;
    var t = String(valor).trim().toLowerCase();
    return ['si', 'sí', 'x', 'true', 'verdadero', '1', 'y', 'yes', '✔', '✓'].indexOf(t) !== -1;
}

function leerOrigenes(db) {
    return leerColumnaUnica(db, HOJA_ORIGENES, 'origen');
}

function leerAreas(db) {
    return leerColumnaUnica(db, HOJA_AREAS, 'area');
}

function leerUnidades(db) {
    return leerColumnaUnica(db, HOJA_UNIDADES, 'unidad');
}

function leerTiposEvidencia(db) {
    return leerColumnaUnica(db, HOJA_TIPOS_EVIDENCIA, 'tipo_evidencia');
}

function leerSectoresOcultos(db) {
    return leerColumnaUnica(db, HOJA_SECTORES_OCULTOS, 'sector');
}

/**
 * Configuración de campos: { 'Capacitación': { area_visitada: 'obligatorio', ... }, ... }
 *
 * Lo que no esté aquí la PWA lo resuelve con sus defaults, así que una pestaña vacía o
 * inexistente NO deja los formularios sin campos: los deja como venían.
 */
function leerCamposActividad(db) {
    var hoja = db.getSheetByName(HOJA_CAMPOS);
    if (!hoja || hoja.getLastRow() < 2) return {};

    var datos = hoja.getDataRange().getValues();
    var col = function (nombre) { return datos[0].indexOf(nombre); };
    var iTipo = col('tipo'), iCampo = col('campo'), iModo = col('modo');
    if (iTipo === -1 || iCampo === -1 || iModo === -1) return {};

    var salida = {};
    for (var i = 1; i < datos.length; i++) {
        var tipo = String(datos[i][iTipo]).trim();
        var campo = String(datos[i][iCampo]).trim();
        var modo = String(datos[i][iModo]).trim().toLowerCase();
        if (!tipo || !campo || !modo) continue;
        if (!salida[tipo]) salida[tipo] = {};
        salida[tipo][campo] = modo;
    }
    return salida;
}

/**
 * Configuración de campos de Visita, Sector y Estrategia:
 *   { visita: { hospital: 'obligatorio', ... }, sector: {...}, estrategia: {...} }
 *
 * Pestaña "CamposFormularios": formulario | campo | modo. Devuelve `null` —no `{}`— si la
 * pestaña no existe o está vacía: la PWA distingue "nadie ha configurado" de "configurado".
 */
function leerCamposFormularios(db) {
    var hoja = db.getSheetByName(HOJA_CAMPOS_FORMULARIOS);
    if (!hoja || hoja.getLastRow() < 2) return null;

    var datos = hoja.getDataRange().getValues();
    var col = function (nombre) { return datos[0].indexOf(nombre); };
    var iForm = col('formulario'), iCampo = col('campo'), iModo = col('modo');
    if (iForm === -1 || iCampo === -1 || iModo === -1) return null;

    var salida = {};
    for (var i = 1; i < datos.length; i++) {
        var form = String(datos[i][iForm]).trim();
        var campo = String(datos[i][iCampo]).trim();
        var modo = String(datos[i][iModo]).trim().toLowerCase();
        if (!form || !campo || !modo) continue;
        if (!salida[form]) salida[form] = {};
        salida[form][campo] = modo;
    }
    return Object.keys(salida).length ? salida : null;
}

/**
 * Reglas de captura: { origen_min_digitos: 6, origen_min_caracteres: 3 }.
 * Pestaña "ReglasCaptura": clave | valor. `null` si no existe o está vacía: la PWA usa sus valores
 * por defecto, igual que con los campos de los formularios.
 */
function leerReglasCaptura(db) {
    var hoja = db.getSheetByName(HOJA_REGLAS_CAPTURA);
    if (!hoja || hoja.getLastRow() < 2) return null;

    var datos = hoja.getDataRange().getValues();
    var iClave = datos[0].indexOf('clave'), iValor = datos[0].indexOf('valor');
    if (iClave === -1 || iValor === -1) return null;

    var salida = {};
    for (var i = 1; i < datos.length; i++) {
        var clave = String(datos[i][iClave]).trim();
        var valor = Number(datos[i][iValor]);
        if (clave && isFinite(valor)) salida[clave] = valor;
    }
    return Object.keys(salida).length ? salida : null;
}

/** Correos con acceso al módulo de administración. */
function leerAdmins(db) {
    return leerColumnaUnica(db, HOJA_ADMINS, 'correo').map(function (c) {
        return c.toLowerCase();
    });
}

function leerEducadores(db) {
    var hoja = db.getSheetByName(HOJA_EDUCADORES);
    if (!hoja) return [];

    var datos = hoja.getDataRange().getValues();
    var salida = [];

    for (var i = 1; i < datos.length; i++) {
        if (String(datos[i][0]).trim() === '') continue;
        salida.push({
            nombre: String(datos[i][0]).trim(),
            correo: String(datos[i][1] || '').trim()
        });
    }
    return salida;
}

/** Temas de marca personalizados (Administración → Apariencia). Sin pestaña o sin filas,
 *  arreglo vacío — la PWA se queda con los 3 temas base, que no dependen de esto. */
function leerTemas(db) {
    var hoja = db.getSheetByName(HOJA_TEMAS);
    if (!hoja) return [];

    var datos = hoja.getDataRange().getValues();
    var salida = [];

    for (var i = 1; i < datos.length; i++) {
        var clave = String(datos[i][0] || '').trim();
        if (clave === '') continue;
        salida.push({
            clave: clave,
            nombre: String(datos[i][1] || '').trim(),
            modo: String(datos[i][2] || 'claro').trim(),
            paper: String(datos[i][3] || '').trim(),
            ink: String(datos[i][4] || '').trim()
        });
    }
    return salida;
}

// ---------- UPSERT DE VISITAS ----------

/**
 * Recibe el árbol de visitas de la PWA (modelo v4) y lo aplana en tres pestañas: Visitas
 * (padre = visita x sector), Actividades (hija) y Materiales_Capturados (nieta).
 * Devuelve los ids procesados para que la app marque lo sincronizado.
 */
/**
 * Arma las filas de Sheets (visitas×sector, actividades, materiales) para un lote de visitas.
 * Extraída de `guardarVisitas` para que `exportarASheets()` —el drenado diario de
 * `pdt_export_cola`— produzca EXACTAMENTE las mismas filas que el camino de escritura
 * directa, sin duplicar el mapeo. `identidad` sigue siendo la fuente del correo/nombre: aquí
 * ya no es "la identidad verificada de esta petición" sino la que quedó guardada en la cola
 * al momento de encolar, pero el criterio ("el correo nunca lo decide el cliente") es el mismo.
 */
function filasDeVisitas(visitas, identidad) {
    var filasPadre = [];
    var filasHija = [];
    var filasMateriales = [];
    var ahora = new Date();

    visitas.forEach(function (visita) {
        // El estado ya no se deriva: es un dato que manda la app (programada/en-proceso/
        // finalizada/cancelada). La hoja registra lo que pasó, no lo recalcula.
        var estado = visita.estado || 'programada';
        var checkIn = visita.check_in || {};
        var checkOut = visita.check_out || {};
        var permanencia = permanenciaMinutos(checkIn, checkOut);

        (visita.sectores || []).forEach(function (sector) {
            var idPadre = visita.id + '::' + sector.id;

            filasPadre.push({
                id: idPadre,
                valores: [
                    // El correo SIEMPRE es el de la identidad verificada, nunca el que mande
                    // el cliente: es la garantía real de que "quién" no se puede falsificar
                    // editando el localStorage. El nombre sí puede venir de ahí de respaldo.
                    idPadre, visita.id, identidad.nombre || visita.educador || '', identidad.correo,
                    visita.cliente || '', visita.hospital || '',
                    visita.dia || '', visita.hora_inicio || '', visita.hora_fin || '',
                    sector.nombre || '', sector.objetivo || '', (sector.origen || []).join(', '),
                    estado, visita.motivo_cancelacion || '',
                    checkIn.momento || '', checkIn.lat != null ? checkIn.lat : '',
                    checkIn.lng != null ? checkIn.lng : '', checkIn.precision_m != null ? checkIn.precision_m : '',
                    direccionDe(checkIn), checkIn.usuario || '', checkIn.dispositivo || '',
                    checkIn.error || '',
                    checkOut.momento || '', checkOut.lat != null ? checkOut.lat : '',
                    checkOut.lng != null ? checkOut.lng : '', checkOut.precision_m != null ? checkOut.precision_m : '',
                    direccionDe(checkOut), checkOut.usuario || '', checkOut.error || '',
                    permanencia != null ? permanencia : '', (visita.reagendas || []).length, ahora,
                    sector.solicitado_por || '',
                    (sector.guardado || {}).momento || '', (sector.guardado || {}).usuario || '',
                    visita.zona || '', visita.ejecutivo || '', visita.notas || '',
                    visita.id_estrategia || '',
                    visita.tipo || 'cliente', visita.motivo || '',
                    visita.es_prospecto === true,
                    visita.calendar_event_id || '',
                    sector.programado === true,
                    (visita.ids_estrategias && visita.ids_estrategias.length
                        ? visita.ids_estrategias : (visita.id_estrategia ? [visita.id_estrategia] : [])).join('; '),
                    visita.creada || ''
                ]
            });

            (sector.actividades || []).forEach(function (act) {
                var contacto = act.contacto || {};
                var evidencia = act.evidencia || {};
                var sello = act.guardada || {};

                // "Subir Actividad" con más de un sector: resuelve los ids a nombres —
                // vacío para una actividad normal de un solo sector.
                var sectoresMultiples = (act.sectores_ids || []).map(function (id) {
                    var nombre = '';
                    (visita.sectores || []).forEach(function (s) { if (s.id === id) nombre = s.nombre || ''; });
                    return nombre;
                }).filter(function (n) { return n; }).join(', ');

                filasHija.push({
                    id: act.id,
                    valores: [
                        act.id, idPadre, visita.id, sector.nombre || '',
                        act.tipo || '', act.area_visitada || '',
                        contacto.nombre || '', contacto.cargo || '', contacto.servicio || '',
                        // `storage:<ruta>` marca un archivo en Supabase Storage: no es un enlace y
                        // no debe pisar la URL de Drive que pone `copiarEvidenciaADrive` (vacío =
                        // se preserva lo que ya hay en la celda).
                        (String(evidencia.url || '').indexOf('storage:') === 0 ? '' : (evidencia.url || '')),
                        evidencia.estado || '',
                        act.creada || '', ahora,
                        sello.momento || '', sello.usuario || '', sello.dispositivo || '',
                        act.resultado_seguimiento || '',
                        sectoresMultiples,
                        act.fecha_documento || '', evidencia.adjuntada || ''
                    ]
                });

                (act.materiales || []).forEach(function (mat) {
                    filasMateriales.push({
                        id: mat.id,
                        valores: [
                            mat.id, act.id, idPadre, visita.id, sector.nombre || '',
                            mat.material || '', mat.cantidad || '', mat.unidad || '',
                            mat.origen || '', ahora,
                            mat.creado || ''
                        ]
                    });
                });
            });
        });
    });

    return { padres: filasPadre, hijas: filasHija, materiales: filasMateriales };
}

/**
 * Ruta de COMPATIBILIDAD: escritura directa Apps Script → Sheets + espejo, para cualquier
 * dispositivo que aún tenga en caché (service worker) una versión de la PWA que postee
 * `guardarVisitas` en vez de llamar a `pdt_visitas_guardar_sesion` directo en Supabase. El
 * camino nuevo, caliente, es ese RPC — ver `20260825_pdt_supabase_primero.sql` y
 * `js/sync.js:sincronizarVisitas`. Esta función puede retirarse una vez que no queden clientes
 * viejos en circulación.
 */
function guardarVisitas(visitas, identidad) {
    var hojaVisitas = obtenerHoja(HOJA_VISITAS, ENCABEZADOS_VISITAS);
    var hojaActividades = obtenerHoja(HOJA_ACTIVIDADES, ENCABEZADOS_ACTIVIDADES);
    var hojaMateriales = obtenerHoja(HOJA_MATERIALES_CAPTURA, ENCABEZADOS_MATERIALES_CAPTURA);

    var filas = filasDeVisitas(visitas, identidad);

    // Estas columnas se preservan: la app suele mandarlas vacías (evidencia y resultado del
    // seguimiento se completan después, dirección se cachea aquí, y `calendar_event_id` lo
    // puede conocer un dispositivo que no es el que manda este envío) y un re-sync sin esto
    // borraría lo que ya está en la hoja.
    upsert(hojaVisitas, ENCABEZADOS_VISITAS, filas.padres,
        ['checkin_direccion', 'checkout_direccion', 'calendar_event_id']);
    upsert(hojaActividades, ENCABEZADOS_ACTIVIDADES, filas.hijas, ['evidencia_url', 'evidencia_estado', 'resultado_seguimiento', 'sectores_multiples']);
    upsert(hojaMateriales, ENCABEZADOS_MATERIALES_CAPTURA, filas.materiales, []);

    // ESPEJO. Va DESPUÉS de escribir en Sheets y a propósito: Sheets es la fuente operativa
    // de ESTE camino de compatibilidad y no debe depender de que Supabase esté arriba. Si el
    // espejo falla, la visita sigue marcada como no sincronizada en la PWA y se reintenta sola
    // en el siguiente envío.
    var espejo = supabaseRPC('pdt_espejo_guardar', {
        p_correo: identidad.correo,
        p_visitas: visitas
    });

    return {
        status: 'ok',
        espejo: espejo !== null,
        ids: visitas.map(function (v) { return v.id; }),
        padres: filas.padres.length,
        actividades: filas.hijas.length,
        materiales: filas.materiales.length
    };
}

/**
 * Export principal: Supabase es el almacenamiento de las visitas, y Sheets es una copia de
 * reporte que se regenera desde `pdt_export_cola` (llenada por `pdt_visitas_guardar_sesion`
 * en cada guardado). Se llama sola cada minuto (`instalarTriggerExport`) para que Sheets
 * quede casi al día sin depender de una corrida nocturna; también es segura de correr a mano
 * desde el editor si alguien necesita la hoja al día de inmediato.
 *
 * Tomar/confirmar en dos pasos (no "leer y borrar"): si esta función se cae a la mitad, lo no
 * confirmado vuelve a estar disponible a los 30 min (`pdt_export_tomar`) en vez de perderse.
 */
function exportarASheets() {
    // El mismo candado que `doPost`: si no, el export y una escritura heredada (guardarVisitas,
    // subirEvidencia…) agregan filas a la misma hoja con `getLastRow()+1` y se pisan.
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(60000)) { Logger.log('exportarASheets: otra corrida tiene el candado.'); return 0; }
    // Cada etapa por separado: si una falla (una hoja con otras columnas, un límite de Sheets…)
    // la otra sigue, y el error queda ANOTADO en la pestaña "Export_Log" en vez de perderse en
    // los registros del script — donde nadie lo ve.
    var total = 0;
    try {
        total = exportarVisitasASheets();
        if (total) registrarExport('visitas', total, '');
    } catch (err) {
        registrarExport('visitas', 0, String(err && err.message || err));
        Logger.log('exportarVisitasASheets falló: %s', err);
    }
    try {
        var n = exportarEntidadesASheets();
        if (n) registrarExport('entidades', n, '');
    } catch (err) {
        registrarExport('entidades', 0, String(err && err.message || err));
        Logger.log('exportarEntidadesASheets falló: %s', err);
    } finally {
        lock.releaseLock();
    }
    return total;
}

/** Una línea por corrida que hizo algo o falló, en la pestaña "Export_Log" (últimas ~500). */
function registrarExport(etapa, registros, error) {
    try {
        var hoja = obtenerHoja('Export_Log', ['momento', 'etapa', 'registros', 'error']);
        hoja.appendRow([new Date(), etapa, registros, error]);
        var filas = hoja.getLastRow();
        if (filas > 600) hoja.deleteRows(2, filas - 500);
    } catch (err) {
        Logger.log('No se pudo escribir Export_Log: %s', err);
    }
}

function exportarVisitasASheets() {
    // Las hojas se abren SOLO cuando hay algo que escribir: con la cola vacía —lo normal— una
    // corrida cuesta una llamada a Supabase, no abrir tres pestañas.
    var hojaVisitas = null, hojaActividades = null, hojaMateriales = null;

    var limiteMs = new Date().getTime() + 5 * 60 * 1000; // deja margen antes del límite de 6 min
    var totalExportadas = 0;

    while (new Date().getTime() < limiteMs) {
        var filas = supabaseRPC('pdt_export_tomar', { p_limite: 200 });
        if (!filas || filas.length === 0) break;

        if (!hojaVisitas) {
            hojaVisitas = obtenerHoja(HOJA_VISITAS, ENCABEZADOS_VISITAS);
            hojaActividades = obtenerHoja(HOJA_ACTIVIDADES, ENCABEZADOS_ACTIVIDADES);
            hojaMateriales = obtenerHoja(HOJA_MATERIALES_CAPTURA, ENCABEZADOS_MATERIALES_CAPTURA);
        }

        var visitas = filas.map(function (fila) { return fila.payload; });
        var identidadPorVisita = {};
        filas.forEach(function (fila) {
            identidadPorVisita[fila.id_visita] = { correo: fila.correo, nombre: fila.nombre };
        });

        // `filasDeVisitas` espera UNA identidad por lote; aquí cada fila puede traer la suya
        // (visitas de personas distintas mezcladas en la misma pasada), así que se arma fila
        // por fila para no atribuirle a nadie el correo de otro.
        var padres = [], hijas = [], materiales = [];
        visitas.forEach(function (visita) {
            var identidad = identidadPorVisita[visita.id] || { correo: '', nombre: '' };
            var armado = filasDeVisitas([visita], identidad);
            padres = padres.concat(armado.padres);
            hijas = hijas.concat(armado.hijas);
            materiales = materiales.concat(armado.materiales);
        });

        upsert(hojaVisitas, ENCABEZADOS_VISITAS, padres,
            ['checkin_direccion', 'checkout_direccion', 'calendar_event_id']);
        upsert(hojaActividades, ENCABEZADOS_ACTIVIDADES, hijas, ['evidencia_url', 'evidencia_estado', 'resultado_seguimiento', 'sectores_multiples']);
        upsert(hojaMateriales, ENCABEZADOS_MATERIALES_CAPTURA, materiales, []);

        supabaseRPC('pdt_export_confirmar', { p_ids: filas.map(function (f) { return f.id_visita; }) });
        totalExportadas += filas.length;
    }

    if (totalExportadas) Logger.log('exportarASheets: %s visita(s) exportada(s).', totalExportadas);
    return totalExportadas;
}

/**
 * Copia de respaldo a Sheets de lo demás que vive en Supabase: estrategias, pendientes,
 * eventos, comentarios y revisiones. Drena `pdt_export_entidades` (llenada por triggers) con
 * el mismo tomar/confirmar en dos pasos que las visitas. Upsert por id: reejecutarla o
 * recibir una fila dos veces no duplica nada; un registro borrado en Supabase se borra aquí.
 */
function exportarEntidadesASheets() {
    var destinos = {
        estrategias: { hoja: HOJA_ESTRATEGIAS, encabezados: ENCABEZADOS_ESTRATEGIAS, fila: filaEstrategia },
        pendientes:  { hoja: HOJA_PENDIENTES,  encabezados: ENCABEZADOS_PENDIENTES,  fila: filaPendiente },
        eventos:     { hoja: HOJA_EVENTOS,     encabezados: ENCABEZADOS_EVENTOS,     fila: filaEvento },
        comentarios: { hoja: HOJA_COMENTARIOS, encabezados: ENCABEZADOS_COMENTARIOS, fila: filaComentario },
        revisiones:  { hoja: HOJA_REVISIONES,  encabezados: ENCABEZADOS_REVISIONES,  fila: filaRevision }
    };

    var limiteMs = new Date().getTime() + 4 * 60 * 1000;
    var total = 0;

    while (new Date().getTime() < limiteMs) {
        var lote = supabaseRPC('pdt_export_entidades_tomar', { p_limite: 200 });
        if (!lote || lote.length === 0) break;

        var porEntidad = {};
        var confirmar = [];
        lote.forEach(function (item) {
            if (item.entidad === 'evidencias') {
                // Solo se confirma lo que de verdad quedó copiado: si la actividad aún no llega a
                // Sheets o Drive falla, se reintenta cuando el reclamo expire (30 min).
                var copiada = false;
                try { copiada = copiarEvidenciaADrive(item); }
                catch (err) { Logger.log('copiarEvidenciaADrive %s falló: %s', item.id, err); }
                if (copiada) confirmar.push({ entidad: item.entidad, id: item.id });
                return;
            }
            if (!destinos[item.entidad]) return;
            (porEntidad[item.entidad] = porEntidad[item.entidad] || []).push(item);
            confirmar.push({ entidad: item.entidad, id: item.id });
        });

        Object.keys(porEntidad).forEach(function (entidad) {
            var d = destinos[entidad];
            var hoja = obtenerHoja(d.hoja, d.encabezados);
            var filas = [];
            porEntidad[entidad].forEach(function (item) {
                if (item.fila) {
                    filas.push({ id: item.id, valores: d.fila(item.fila) });
                } else {
                    var n = filaPorId(hoja, item.id);
                    if (n) hoja.deleteRow(n);
                }
            });
            upsert(hoja, d.encabezados, filas, []);
        });

        if (confirmar.length) supabaseRPC('pdt_export_entidades_confirmar', { p_claves: confirmar });
        total += confirmar.length;
        // Si nada del lote se pudo confirmar, seguir pidiendo devolvería lo siguiente pero
        // dejaría este atorado hasta el próximo reclamo: mejor cortar y dejar que el trigger de
        // 15 min reintente.
        if (confirmar.length === 0) break;
    }

    if (total) Logger.log('exportarEntidadesASheets: %s registro(s).', total);
    return total;
}

/**
 * Respaldo en Drive de una evidencia subida a Supabase Storage. Devuelve true si ya no hay nada
 * pendiente (copiada, ya estaba copiada o el registro se borró) y false si hay que reintentar.
 *
 * El nombre del archivo es el id de la actividad + su extensión: si ya existe uno con ese
 * nombre (la evidencia se volvió a subir) se manda a la papelera y se crea el nuevo, así nunca
 * quedan duplicados.
 */
function copiarEvidenciaADrive(item) {
    var r = item.fila;
    if (!r) return true;
    if (r.drive_url) return true;

    var clave = claveServicioSupabase();
    if (!clave) return false;
    var cab = { apikey: clave, Authorization: 'Bearer ' + clave };

    // La actividad tiene que estar ya en la hoja: ahí se escribe el enlace. Las visitas se
    // exportan antes que las entidades, así que casi siempre está.
    var hoja = obtenerHoja(HOJA_ACTIVIDADES, ENCABEZADOS_ACTIVIDADES);
    var fila = filaPorId(hoja, r.id);
    if (!fila) return false;

    // Cliente, para la subcarpeta: actividad → visita.
    var cliente = '';
    var act = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/pdt_actividades?id=eq.' + encodeURIComponent(r.id) + '&select=id_visita',
        { headers: cab, muteHttpExceptions: true });
    var actJson = JSON.parse(act.getContentText() || '[]');
    if (actJson.length) {
        var vis = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/pdt_visitas?id=eq.' + encodeURIComponent(actJson[0].id_visita) + '&select=cliente',
            { headers: cab, muteHttpExceptions: true });
        var visJson = JSON.parse(vis.getContentText() || '[]');
        if (visJson.length) cliente = visJson[0].cliente || '';
    }

    var descarga = UrlFetchApp.fetch(
        SUPABASE_URL + '/storage/v1/object/evidencias/' + r.ruta.split('/').map(encodeURIComponent).join('/'),
        { headers: cab, muteHttpExceptions: true });
    if (descarga.getResponseCode() !== 200) return false;

    var m = String(r.ruta).match(/\.[A-Za-z0-9]{1,5}$/);
    var nombre = r.id + (m ? m[0] : '');
    var blob = descarga.getBlob().setName(nombre);

    var carpeta = carpetaDeCliente(cliente);
    var previos = carpeta.getFilesByName(nombre);
    while (previos.hasNext()) previos.next().setTrashed(true);

    var archivo = carpeta.createFile(blob);
    try {
        archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (err) {
        console.warn('No se pudo abrir el enlace público, queda restringido al dominio: ' + err);
    }

    var url = archivo.getUrl();
    hoja.getRange(fila, ENCABEZADOS_ACTIVIDADES.indexOf('evidencia_url') + 1).setValue(url);
    supabaseRPC('pdt_evidencia_drive_url', { p_id: r.id, p_url: url });
    return true;
}

function filaEstrategia(r) {
    return [
        r.id, r.cliente || '', r.sector || '', r.grupo_articulo || '', r.etapa || '',
        r.proyecto || '',
        Array.isArray(r.productos) ? r.productos.join('; ') : (r.productos || ''),
        r.observaciones || '', r.actualizado || '', r.actualizado_por || '',
        r.actualizado_correo || '', r.tipo_estrategia || ''
    ];
}

function filaPendiente(r) {
    return [
        r.id, r.id_visita || '', r.cliente || '', r.hospital || '', r.descripcion || '',
        r.estado || '', r.creado_por || '', r.creado_correo || '', r.creado_en || '',
        r.resuelto_en || '', r.resuelto_por || '', r.resuelto_correo || ''
    ];
}

function filaEvento(r) {
    return [
        r.id, r.tipo || '', r.momento || '', r.id_visita || '', r.cliente || '', r.hospital || '',
        r.educador || '', r.educador_correo || '', r.dispositivo || '',
        JSON.stringify(r.datos || {}), r.actualizado || ''
    ];
}

function filaComentario(r) {
    return [
        r.id, r.momento || '', r.ambito || '', r.id_ambito || '', r.id_visita || '',
        r.cliente || '', r.hospital || '', r.usuario || '', r.usuario_correo || '',
        r.texto || '', r.actualizado || ''
    ];
}

function filaRevision(r) {
    return [
        r.id, r.momento || '', r.flujo || '', r.ambito || '', r.id_ambito || '',
        r.id_visita || '', r.educador_correo || '', r.resultado || '', r.observaciones || '',
        r.revisor || '', r.revisor_correo || '', new Date()
    ];
}

/**
 * Corre UNA VEZ desde el editor para instalar el trigger de exportación. Borra cualquier
 * trigger previo de `exportarASheets` antes de crear el nuevo, para poder reejecutarla sin
 * duplicar.
 *
 * Cada 15 minutos en vez de una vez al día: Sheets tarda como máximo ese margen en reflejar
 * una visita nueva, en vez de hasta 24h. El drenado en dos pasos (`pdt_export_tomar`/
 * `pdt_export_confirmar`, con reclamo que expira a los 30 min si la corrida se cae) sigue
 * siendo lo que evita exportar dos veces aunque dos corridas se traslapen.
 */
function instalarTriggerExport() {
    ScriptApp.getProjectTriggers().forEach(function (t) {
        if (t.getHandlerFunction() === 'exportarASheets') ScriptApp.deleteTrigger(t);
    });
    // Cada 10 min: a 1 min el vaciado constante de las colas de export (tomar/confirmar) era una de
    // las mayores fuentes de Disk IO en Supabase. Sheets es una copia, no necesita ser instantánea.
    ScriptApp.newTrigger('exportarASheets').timeBased().everyMinutes(10).create();
}

/** Minutos entre check-in y check-out. null si falta cualquiera de los dos momentos. */
function permanenciaMinutos(checkIn, checkOut) {
    if (!checkIn.momento || !checkOut.momento) return null;
    var ms = new Date(checkOut.momento).getTime() - new Date(checkIn.momento).getTime();
    return Math.round(ms / 60000);
}

/** Dirección aproximada de un check: la que ya trae la app, o geocodificada aquí y cacheada. */
function direccionDe(check) {
    if (check.direccion) return check.direccion;
    if (check.lat == null || check.lng == null) return '';
    return direccionAprox(check.lat, check.lng);
}

/**
 * Convierte lat/lng en una dirección legible con el servicio Maps de Apps Script.
 * Se cachea por coordenada (redondeada a ~1m) en ScriptProperties: evita gastar cuota de
 * Maps re-geocodificando la misma visita en cada sincronización.
 *
 * NUNCA lanza: si Maps falla, no hay cuota o no hay red, se devuelve '' y la sincronización
 * de visitas sigue su curso. La dirección es un dato de cortesía, no un requisito.
 */
function direccionAprox(lat, lng) {
    var clave = 'GEOCODE_' + lat.toFixed(5) + '_' + lng.toFixed(5);
    var props = PropertiesService.getScriptProperties();

    var cacheada = props.getProperty(clave);
    if (cacheada !== null) return cacheada; // incluye '' cacheado (ya se intentó y no hubo resultado)

    var direccion = '';
    try {
        var resultado = Maps.newGeocoder().reverseGeocode(lat, lng);
        if (resultado && resultado.results && resultado.results.length > 0) {
            direccion = resultado.results[0].formatted_address || '';
        }
    } catch (err) {
        console.warn('Geocodificación falló para ' + lat + ',' + lng + ': ' + err);
    }

    props.setProperty(clave, direccion);
    return direccion;
}

/** Upsert de eventos auditables. Son inmutables: esto solo hace idempotente un reenvío. */
function guardarEventos(eventos, identidad) {
    var hoja = obtenerHoja(HOJA_EVENTOS, ENCABEZADOS_EVENTOS);
    var ahora = new Date();

    var filas = eventos.map(function (ev) {
        return {
            id: ev.id,
            valores: [
                ev.id, ev.tipo || '', ev.momento || '', ev.id_visita || '',
                ev.cliente || '', ev.hospital || '',
                identidad.nombre || ev.educador || '', identidad.correo,
                ev.dispositivo || '', JSON.stringify(ev.datos || {}), ahora
            ]
        };
    });

    upsert(hoja, ENCABEZADOS_EVENTOS, filas, []);

    // ESPEJO. Después de Sheets y a propósito: la hoja es la fuente operativa y no debe
    // depender de que Supabase esté arriba. Si falla, los eventos siguen marcados como no
    // sincronizados en la PWA y se reintentan solos en el siguiente envío.
    var espejo = supabaseRPC('pdt_eventos_guardar', {
        p_educador_correo: identidad.correo,
        p_educador: identidad.nombre || '',
        p_eventos: eventos
    });

    return {
        status: 'ok',
        espejo: espejo !== null,
        ids: eventos.map(function (e) { return e.id; })
    };
}

/**
 * Reemplaza los catálogos administrables (Tipos de actividad, Orígenes, Educadores, Admins).
 * Gated por identidad: solo un correo que YA esté en la hoja "Admins" puede llamar esto. Es
 * un reemplazo completo, no un upsert por fila — son catálogos de decenas de filas como mucho,
 * y el módulo admin siempre manda la lista entera, así que un upsert parcial solo complicaría
 * borrar algo (¿cómo le dices al upsert "esta fila ya no debe existir"?).
 */
/**
 * Visitas del EQUIPO, leídas del espejo de Supabase.
 *
 * Pasa por aquí y no directo desde la PWA por una razón concreta: la app solo tiene la clave
 * anónima, que es pública —viaja en su propio JavaScript—. Con ella, cualquiera podría pedir
 * las visitas de cualquier correo. Aquí la identidad ya fue verificada contra Google, así que
 * el correo que se le pasa a Postgres es real y el recorte por jerarquía significa algo.
 *
 * Un administrador REAL ve TODO, no solo su jerarquía (`pdt_alcance` es puramente jerárquico:
 * sin esto, alguien que nunca se puso como subordinado del admin en Jerarquía quedaba
 * invisible, incluso simulándolo con "Ver como"). `esAdmin` se evalúa aquí, contra la
 * identidad YA VERIFICADA por Google —nunca contra lo que la PWA diga que está simulando—,
 * así que esto es de lectura únicamente y no abre ninguna puerta de escritura de más.
 */
function leerVisitasEquipo(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var datos = supabaseRPC('pdt_visitas_en_alcance', {
        p_correo: identidad.correo,
        p_desde: body.desde || null,
        p_hasta: body.hasta || null,
        p_limite: body.limite || 2000,
        p_todas: esAdmin(db, identidad.correo)
    });

    if (datos === null) {
        return {
            status: 'ok', visitas: [], espejo: false,
            mensaje: 'El espejo no está configurado o no respondió.'
        };
    }
    return { status: 'ok', visitas: datos, espejo: true };
}

/**
 * Sube lo que ESTE dispositivo acaba de leer de SU PROPIO Google Calendar
 * (`listarCompromisos()` en el cliente). Solo va a Supabase —a diferencia de visitas/eventos,
 * esto no es dato operativo de la hoja, es un espejo de lectura para que un gerente pueda ver
 * "lo demás" que su gente tiene agendado sin que el token del gerente necesite leer el
 * calendario de nadie más (ver `20260813_pdt_calendar_compromisos.sql`).
 */
function guardarCompromisosCalendar(body, identidad) {
    var espejo = supabaseRPC('pdt_calendar_compromisos_guardar', {
        p_correo: identidad.correo,
        p_compromisos: body.compromisos || [],
        p_desde: body.desde || null,
        p_hasta: body.hasta || null
    });
    return { status: 'ok', espejo: espejo !== null };
}

/**
 * Lee, para el correo verificado, los compromisos de Calendar que su equipo ya subió — el
 * mismo criterio de alcance que `leerVisitasEquipo`, y por la misma razón pasa por aquí y no
 * directo desde la PWA: el correo que llega a Postgres tiene que ser el que Google ya verificó.
 */
function leerCompromisosCalendarEquipo(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var datos = supabaseRPC('pdt_calendar_compromisos_en_alcance', {
        p_correo: identidad.correo,
        p_desde: body.desde || null,
        p_hasta: body.hasta || null,
        p_todas: esAdmin(db, identidad.correo)
    });

    if (datos === null) {
        return { status: 'ok', compromisos: [], espejo: false };
    }
    return { status: 'ok', compromisos: datos, espejo: true };
}

/**
 * Registra revisiones. Va a Supabase Y a Sheets: la hoja es la capa operativa y es donde
 * hoy se audita, y Supabase es lo que permite consultar por jerarquía sin repartir la hoja.
 *
 * El revisor lo impone el servidor con la identidad verificada. Lo que el cliente diga en
 * ese campo se ignora: si no, cualquiera podría firmar una aprobación a nombre de su jefe.
 */
function guardarRevisiones(revisiones, identidad) {
    if (revisiones.length === 0) return { status: 'ok', ids: [] };

    var espejo = supabaseRPC('pdt_revision_guardar', {
        p_revisor_correo: identidad.correo,
        p_revisor: identidad.nombre || '',
        p_revisiones: revisiones
    });

    var hoja = obtenerHoja(HOJA_REVISIONES, ENCABEZADOS_REVISIONES);
    var ahora = new Date();

    // Los ids ya escritos: un reenvío tras falla de red no debe duplicar la auditoría.
    var existentes = {};
    if (hoja.getLastRow() > 1) {
        var previos = hoja.getRange(2, 1, hoja.getLastRow() - 1, 1).getValues();
        for (var i = 0; i < previos.length; i++) existentes[String(previos[i][0])] = true;
    }

    var filas = [];
    revisiones.forEach(function (r) {
        if (!r || !r.id || existentes[String(r.id)]) return;
        filas.push([
            r.id, r.momento || '', r.flujo || '', r.ambito || '', r.id_ambito || '',
            r.id_visita || '', r.educador_correo || '', r.resultado || '',
            r.observaciones || '',
            identidad.nombre || '', identidad.correo, ahora
        ]);
    });

    if (filas.length > 0) {
        hoja.getRange(hoja.getLastRow() + 1, 1, filas.length, ENCABEZADOS_REVISIONES.length)
            .setValues(filas);
    }

    return {
        status: 'ok',
        espejo: espejo !== null,
        ids: revisiones.map(function (r) { return r.id; }),
        insertadas: filas.length
    };
}

/** Flujos activos y revisiones que este usuario puede ver, en una sola ida. */
function leerRevisiones(identidad) {
    var flujos = supabaseRPC('pdt_flujos_activos', {});
    var revisiones = supabaseRPC('pdt_revisiones_en_alcance', {
        p_correo: identidad.correo, p_limite: 5000
    });

    if (flujos === null && revisiones === null) {
        return { status: 'ok', flujos: [], revisiones: [], espejo: false };
    }
    return {
        status: 'ok',
        flujos: flujos || [],
        revisiones: revisiones || [],
        espejo: true
    };
}

/**
 * Comentarios. Se INSERTAN, nunca se hace upsert: un comentario que se puede reescribir deja
 * de servir para reconstruir una conversación. El id sirve para no duplicar si el mismo lote
 * se reenvía tras una falla de red.
 */
function guardarComentarios(comentarios, identidad) {
    if (comentarios.length === 0) return { status: 'ok', ids: [] };

    var hoja = obtenerHoja(HOJA_COMENTARIOS, ENCABEZADOS_COMENTARIOS);
    var ahora = new Date();

    // Los ids que ya están en la hoja: un reenvío no debe escribir dos veces lo mismo.
    var existentes = {};
    if (hoja.getLastRow() > 1) {
        var previos = hoja.getRange(2, 1, hoja.getLastRow() - 1, 1).getValues();
        for (var i = 0; i < previos.length; i++) existentes[String(previos[i][0])] = true;
    }

    var filas = [];
    comentarios.forEach(function (c) {
        if (!c || !c.id || existentes[String(c.id)]) return;
        filas.push([
            c.id, c.momento || '', c.ambito || '', c.id_ambito || '', c.id_visita || '',
            c.cliente || '', c.hospital || '',
            // El autor SIEMPRE es la identidad verificada, nunca la que mande el cliente.
            identidad.nombre || c.usuario || '', identidad.correo,
            c.texto || '', ahora
        ]);
    });

    if (filas.length > 0) {
        hoja.getRange(hoja.getLastRow() + 1, 1, filas.length, ENCABEZADOS_COMENTARIOS.length)
            .setValues(filas);
    }

    // ESPEJO, igual que los eventos: después de la hoja y sin poder tumbarla.
    var espejo = supabaseRPC('pdt_comentarios_guardar', {
        p_usuario_correo: identidad.correo,
        p_usuario: identidad.nombre || '',
        p_comentarios: comentarios
    });

    return {
        status: 'ok',
        espejo: espejo !== null,
        ids: comentarios.map(function (c) { return c.id; }),
        insertados: filas.length
    };
}

/**
 * Cliente × Sector × Grupo de Artículo: upsert por id, igual que Visitas/Actividades. A
 * diferencia de una visita, aquí no hay dueño: cualquiera puede corregir la fila de cualquiera,
 * así que no se compara contra "lo que ya había" antes de sobrescribir.
 */
function guardarEstrategias(estrategias, identidad) {
    if (estrategias.length === 0) return { status: 'ok', ids: [] };

    var hoja = obtenerHoja(HOJA_ESTRATEGIAS, ENCABEZADOS_ESTRATEGIAS);
    var ahora = new Date();

    var filas = estrategias.filter(function (e) { return e && e.id; }).map(function (e) {
        return {
            id: e.id,
            valores: [
                e.id, e.cliente || '', e.sector || '', e.grupo_articulo || '', e.etapa || '',
                e.proyecto || '', e.productos || '', e.observaciones || '',
                ahora, identidad.nombre || '', identidad.correo || '', e.tipo_estrategia || ''
            ]
        };
    });

    upsert(hoja, ENCABEZADOS_ESTRATEGIAS, filas, []);

    return { status: 'ok', ids: filas.map(function (f) { return f.id; }) };
}

/** Todas las estrategias, como objetos. Referencia compartida: no se recorta por alcance. */
function leerEstrategias() {
    var hoja = obtenerHoja(HOJA_ESTRATEGIAS, ENCABEZADOS_ESTRATEGIAS);
    if (hoja.getLastRow() < 2) return { status: 'ok', estrategias: [] };

    var datos = hoja.getRange(2, 1, hoja.getLastRow() - 1, ENCABEZADOS_ESTRATEGIAS.length).getValues();
    var estrategias = datos
        .filter(function (fila) { return String(fila[0]).trim() !== ''; })
        .map(function (fila) {
            var obj = {};
            ENCABEZADOS_ESTRATEGIAS.forEach(function (col, i) { obj[col] = fila[i]; });
            obj.actualizado = obj.actualizado ? new Date(obj.actualizado).toISOString() : '';
            return obj;
        });

    return { status: 'ok', estrategias: estrategias };
}

// ---------- catálogos de Estrategia (viven en Supabase, no en Sheets) ----------

/** Solo los tipos de estrategia ACTIVOS, en orden — para el selector de captura. */
function leerCatalogoEstrategiaTipos() {
    var r = supabaseRPC('pdt_estrategia_tipos_admin', {});
    if (!r) throw new Error('Sin respuesta de Supabase');
    return r.filter(function (t) { return t.activo; })
            .sort(function (a, b) { return a.orden - b.orden; })
            .map(function (t) { return { nombre: t.nombre, descripcion: t.descripcion || '' }; });
}

/** Solo las etapas ACTIVAS, en orden — para el selector de captura. */
function leerCatalogoEtapas() {
    var r = supabaseRPC('pdt_etapas_admin', {});
    if (!r) throw new Error('Sin respuesta de Supabase');
    return r.filter(function (t) { return t.activo; })
            .sort(function (a, b) { return a.orden - b.orden; })
            .map(function (t) { return t.nombre; });
}

/** Estatus de estrategia ACTIVOS, en orden — para el selector de captura. */
function leerCatalogoEstatus() {
    var r = supabaseRPC('pdt_estrategia_estatus_lista', {});
    if (!r) throw new Error('Sin respuesta de Supabase');
    return r.filter(function (t) { return t.activo; })
            .sort(function (a, b) { return a.orden - b.orden; })
            .map(function (t) { return t.nombre; });
}

/** Ambos catálogos completos (activos e inactivos, con conteo de uso) — para Administración. */
function leerCatalogosEstrategiaAdmin(identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var tipos = supabaseRPCEstricto('pdt_estrategia_tipos_admin', {});
    if (!tipos.ok) return { status: 'error', message: tipos.error };

    var etapas = supabaseRPCEstricto('pdt_etapas_admin', {});
    if (!etapas.ok) return { status: 'error', message: etapas.error };

    return { status: 'ok', tipos: tipos.datos || [], etapas: etapas.datos || [] };
}

/** Carga: { tipos: [{clave,nombre,descripcion,activo,orden}], eliminar: ["clave"] }. */
function guardarEstrategiaTipos(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var guardados = [];
    var borrados = [];

    var tipos = body.tipos || [];
    for (var i = 0; i < tipos.length; i++) {
        var r = supabaseRPCEstricto('pdt_estrategia_tipo_guardar', { p_actor: identidad.correo, p_tipo: tipos[i] });
        if (!r.ok) return { status: 'error', message: r.error, guardados: guardados, borrados: borrados };
        guardados.push(tipos[i].clave);
    }

    var eliminar = body.eliminar || [];
    for (var j = 0; j < eliminar.length; j++) {
        var d = supabaseRPCEstricto('pdt_estrategia_tipo_eliminar', { p_actor: identidad.correo, p_clave: eliminar[j] });
        if (!d.ok) return { status: 'error', message: d.error, guardados: guardados, borrados: borrados };
        borrados.push(eliminar[j]);
    }

    return { status: 'ok', guardados: guardados, borrados: borrados };
}

/** Carga: { etapas: [{clave,nombre,descripcion,activo,orden}], eliminar: ["clave"] }. */
function guardarEtapas(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var guardados = [];
    var borrados = [];

    var etapas = body.etapas || [];
    for (var i = 0; i < etapas.length; i++) {
        var r = supabaseRPCEstricto('pdt_etapa_guardar', { p_actor: identidad.correo, p_etapa: etapas[i] });
        if (!r.ok) return { status: 'error', message: r.error, guardados: guardados, borrados: borrados };
        guardados.push(etapas[i].clave);
    }

    var eliminar = body.eliminar || [];
    for (var j = 0; j < eliminar.length; j++) {
        var d = supabaseRPCEstricto('pdt_etapa_eliminar', { p_actor: identidad.correo, p_clave: eliminar[j] });
        if (!d.ok) return { status: 'error', message: d.error, guardados: guardados, borrados: borrados };
        borrados.push(eliminar[j]);
    }

    return { status: 'ok', guardados: guardados, borrados: borrados };
}

function guardarCatalogosAdmin(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    if (Array.isArray(body.tipos_actividad)) {
        reemplazarHoja(db, HOJA_TIPOS, ['tipo', 'evidencia', 'materiales', 'folio', 'gerente'],
            body.tipos_actividad.map(function (t) {
                return [t.nombre || '', t.evidencia ? 'si' : 'no', t.materiales ? 'si' : 'no', '', ''];
            }));

        // La matriz de campos se reescribe entera junto con los tipos: si un tipo se borró,
        // sus renglones de campos tienen que irse con él o quedarían huérfanos configurando
        // un tipo que ya no existe.
        var filasCampos = [];
        body.tipos_actividad.forEach(function (t) {
            var campos = t.campos || {};
            Object.keys(campos).forEach(function (campo) {
                if (!t.nombre || !campos[campo]) return;
                filasCampos.push([t.nombre, campo, campos[campo]]);
            });
        });
        reemplazarHoja(db, HOJA_CAMPOS, ['tipo', 'campo', 'modo'], filasCampos);

        _tiposCache = null; // se cachea por request; esto invalida la de la próxima llamada
    }
    if (Array.isArray(body.origenes)) {
        reemplazarHoja(db, HOJA_ORIGENES, ['origen'], body.origenes.map(function (o) { return [o]; }));
    }
    if (Array.isArray(body.areas)) {
        reemplazarHoja(db, HOJA_AREAS, ['area'], body.areas.map(function (a) { return [a]; }));
    }
    if (Array.isArray(body.unidades)) {
        reemplazarHoja(db, HOJA_UNIDADES, ['unidad'], body.unidades.map(function (u) { return [u]; }));
    }
    if (Array.isArray(body.tipos_evidencia)) {
        reemplazarHoja(db, HOJA_TIPOS_EVIDENCIA, ['tipo_evidencia'],
            body.tipos_evidencia.map(function (t) { return [t]; }));
    }
    if (Array.isArray(body.sectores_ocultos)) {
        reemplazarHoja(db, HOJA_SECTORES_OCULTOS, ['sector'],
            body.sectores_ocultos.map(function (x) { return [x]; }));
    }
    if (Array.isArray(body.educadores)) {
        reemplazarHoja(db, HOJA_EDUCADORES, ['nombre', 'correo'],
            body.educadores.map(function (e) { return [e.nombre || '', e.correo || '']; }));
    }
    if (Array.isArray(body.admins)) {
        reemplazarHoja(db, HOJA_ADMINS, ['correo'], body.admins.map(function (a) { return [a]; }));
    }
    // Objeto { formulario: { campo: modo } }, no arreglo. Solo se reescribe si vino: un
    // despliegue viejo de la PWA no lo manda y no debe vaciar lo configurado.
    if (body.formularios && typeof body.formularios === 'object') {
        var filasFormularios = [];
        Object.keys(body.formularios).forEach(function (form) {
            var campos = body.formularios[form] || {};
            Object.keys(campos).forEach(function (campo) {
                if (!campos[campo]) return;
                filasFormularios.push([form, campo, campos[campo]]);
            });
        });
        reemplazarHoja(db, HOJA_CAMPOS_FORMULARIOS, ['formulario', 'campo', 'modo'], filasFormularios);
    }
    // Solo si viene: un despliegue viejo de la PWA no lo manda y no debe vaciar lo configurado.
    if (body.reglas_captura && typeof body.reglas_captura === 'object') {
        var filasReglas = Object.keys(body.reglas_captura).map(function (clave) {
            return [clave, body.reglas_captura[clave]];
        });
        reemplazarHoja(db, HOJA_REGLAS_CAPTURA, ['clave', 'valor'], filasReglas);
    }
    if (Array.isArray(body.temas)) {
        reemplazarHoja(db, HOJA_TEMAS, ['clave', 'nombre', 'modo', 'paper', 'ink'],
            body.temas.map(function (t) {
                return [t.clave || '', t.nombre || '', t.modo || 'claro', t.paper || '', t.ink || ''];
            }));
    }

    // ESPEJO. Solo se mandan las secciones que vinieron en el envío, con la misma condición
    // que usa cada `reemplazarHoja` de arriba: si un despliegue viejo de la PWA no manda una,
    // el espejo conserva la que ya tenía en vez de vaciarla en silencio.
    var secciones = {};
    ['tipos_actividad', 'origenes', 'areas', 'unidades', 'tipos_evidencia',
     'sectores_ocultos', 'educadores', 'admins', 'temas'].forEach(function (clave) {
        if (Array.isArray(body[clave])) secciones[clave] = body[clave];
    });

    var espejo = null;
    if (Object.keys(secciones).length > 0) {
        espejo = supabaseRPC('pdt_catalogos_guardar', {
            p_publicado_por: identidad.correo,
            p_catalogos: secciones
        });
    }

    return { status: 'ok', espejo: espejo !== null };
}

/** Vacía la pestaña y la vuelve a escribir completa, con encabezados. */
function reemplazarHoja(libro, nombre, encabezados, filas) {
    var hoja = libro.getSheetByName(nombre);
    if (!hoja) hoja = libro.insertSheet(nombre);
    else hoja.clear();

    hoja.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight('bold');
    hoja.setFrozenRows(1);
    if (filas.length > 0) hoja.getRange(2, 1, filas.length, encabezados.length).setValues(filas);
}

/* ══════════════════ Roles, capacidades y usuarios ══════════════════
 *
 * A diferencia de todo lo demás en este script, esto NO se espeja desde Sheets: los roles
 * viven solo en Postgres. No es una excepción por comodidad, es que una hoja no puede sostener
 * lo que este modelo necesita —herencia entre roles, integridad referencial contra el catálogo
 * de capacidades, negarse a borrar un rol que alguien usa— y mantener media copia en una
 * pestaña editable a mano acabaría en dos verdades distintas sobre quién puede qué.
 *
 * Por eso estas tres acciones usan `supabaseRPCEstricto`: sin copia en la hoja, un fallo
 * silencioso no tiene de dónde recuperarse.
 *
 * Todo pasa por aquí y no directo desde la PWA por lo mismo que `leerVisitasEquipo`: la app
 * solo tiene la clave anónima, que es pública. Con ella cualquiera podría concederse el rol
 * que quisiera, y la lectura expondría el organigrama completo a cualquier visitante.
 */

/**
 * El reporte de Actividades: réplica del dashboard externo (peso % por sector/actividad,
 * desglose mensual por educador, y de qué gerente era cada fila EN LA FECHA de esa
 * actividad — no del organigrama de hoy).
 *
 * Carga: { desde, hasta, sector, actividad, educador } — los cuatro filtros opcionales.
 * `p_todas` lo decide este script contra la identidad YA VERIFICADA, nunca el cliente: un
 * administrador real ve todo; cualquier otro, solo lo suyo y lo de su equipo en los sectores
 * que tenga asignados (`pdt_gerente_sector`).
 */
function leerReporteActividades(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var datos = supabaseRPC('pdt_reporte_actividades', {
        p_correo: identidad.correo,
        p_desde: body.desde || null,
        p_hasta: body.hasta || null,
        p_sector: body.sector || null,
        p_actividad: body.actividad || null,
        p_educador: body.educador || null,
        p_todas: esAdmin(db, identidad.correo)
    });

    if (datos === null) {
        return {
            status: 'ok', reporte: null, espejo: false,
            mensaje: 'El espejo no está configurado o no respondió.'
        };
    }
    return { status: 'ok', reporte: datos, espejo: true };
}

/**
 * Detalle por sector y artículo (ver 20261230_pdt_reporte_detalle.sql). Supabase pone lo
 * capturado y el alcance; aquí se completa con las hojas de catálogo.
 */
function leerDetalleActividades(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var filas = supabaseRPC('pdt_reporte_detalle', {
        p_correo: identidad.correo,
        p_desde: body.desde || null,
        p_hasta: body.hasta || null,
        p_todas: esAdmin(db, identidad.correo)
    });
    if (filas === null) {
        return { status: 'error', mensaje: 'No se pudo leer el detalle. Intenta de nuevo.' };
    }
    return {
        status: 'ok',
        filas: completarDetalle(filas, {
            materiales: tablaDeCatalogo(db, HOJA_MATERIALES),
            clientes: tablaDeCatalogo(db, HOJA_CLIENTES),
            ejecutivos: tablaDeCatalogo(db, HOJA_EJECUTIVOS)
        })
    };
}

/** Filas de una hoja como objetos por encabezado. Texto visible: conserva ceros ("019"). */
function tablaDeCatalogo(db, nombre) {
    var hoja = db.getSheetByName(nombre);
    if (!hoja) return [];
    var datos = hoja.getDataRange().getDisplayValues();
    return datos.slice(1).map(function (fila) {
        var o = {};
        datos[0].forEach(function (titulo, i) { o[String(titulo).trim()] = String(fila[i]).trim(); });
        return o;
    });
}

/** Cruza el detalle con Materiales, Clientes y Ejecutivos. Sin acceso a hojas: solo datos. */
function completarDetalle(filas, catalogos) {
    var SIN = 'No Encontrado';
    var NA = 'No Aplica';
    function zona(z) { return /^\d+$/.test(z || '') ? ('00' + z).slice(-Math.max(3, z.length)) : (z || ''); }
    function indice(tabla, llave) {
        var m = {};
        tabla.forEach(function (f) { var k = llave(f); if (k && !m[k]) m[k] = f; });
        return m;
    }
    var materiales = indice(catalogos.materiales, function (f) { return f[COL_MATERIAL]; });
    var clientes = indice(catalogos.clientes, function (f) { return f[COL_CLIENTE]; });
    var ejecutivos = indice(catalogos.ejecutivos, function (f) {
        return zona(f[COL_ZONA_EJECUTIVO]) + '|' + f['Gpo Cte'];
    });

    return filas.map(function (f) {
        var mat = materiales[String(f.material || '').trim()] || {};
        var cli = clientes[String(f.cliente || '').trim()] || {};
        var partes = /^(\d+)[\s\-–:.]*(.*)$/.exec(String(f.cliente || '').trim()) || [];

        var noCliente = f.es_prospecto ? 'PROSPECTO' : (cli['Cliente'] || partes[1] || SIN);
        var razon = f.es_prospecto ? 'Actualizar BD Clientes'
            : (cli['Nombre 1'] || partes[2] || f.cliente || SIN);
        var codigo = f.material ? (mat['Material'] || String(f.material).split(' ')[0]) : NA;
        var articulo = f.material
            ? (mat['Texto breve de material'] || String(f.material).replace(/^\S+\s+/, ''))
            : SIN;
        var zonaCli = zona(cli[COL_GPO_VENDEDORES]);
        var gpoCte = cli[COL_GRUPO_CLIENTE] || '';
        var eje = ejecutivos[zonaCli + '|' + gpoCte];
        var anio = String(f.fecha_documento || '').slice(0, 4);

        return {
            no_doc: f.no_doc, id_actividad: f.id_actividad,
            fecha_carga: f.fecha_carga, fecha_documento: f.fecha_documento,
            educador: f.educador || f.educador_correo, educador_correo: f.educador_correo,
            tipo: f.tipo, sector: f.sector,
            no_cliente: noCliente, razon_social: razon, hospital: f.hospital,
            grupo_articulo: mat[COL_GRUPO_ARTICULO] || f.sector,
            codigo: codigo, articulo: articulo,
            resultado: f.resultado || NA, folio: f.folio || NA,
            contacto_nombre: f.contacto_nombre, contacto_cargo: f.contacto_cargo,
            contacto_servicio: f.contacto_servicio,
            gerencia_marca: f.gerencia_marca || '',
            id: noCliente + (f.sector || ''),
            gerente_sector: f.gerente_sector || '',
            id_cliente: noCliente + ' ' + razon,
            id_articulo: codigo + ' ' + articulo,
            id_cliente_articulo: noCliente + codigo,
            id_cliente_articulo_periodo: noCliente + codigo + anio,
            id_directorio: eje ? zonaCli + gpoCte : SIN,
            of_vtas: eje ? eje['Cod Of Vtas'] : SIN,
            oficina_ventas: eje ? eje['Oficina Ventas'] : SIN,
            zona: zonaCli || SIN,
            grupo_clientes: eje ? eje['Grupo Cliente'] : SIN,
            region: (eje && eje['Región']) || SIN,
            evidencia_link: f.evidencia_link || '',
            evidencia_archivo: !!f.evidencia_archivo
        };
    });
}

/**
 * Histórico pre-AppSheet, solo lectura (ver 20260728f_pdt_historico_educadores.sql). Un
 * administrador ve de cualquiera; cualquier otro, solo lo propio — el filtro `p_correo` que
 * mande el cliente se IGNORA en ese caso, igual que `p_todas` en `leerReporteActividades`.
 */
function leerHistoricoActividades(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var esAdministrador = esAdmin(db, identidad.correo);
    var r = supabaseRPCEstricto('pdt_historico_actividades_listar', {
        p_correo: esAdministrador ? (body.correo || null) : identidad.correo
    });
    if (!r.ok) return { status: 'error', message: r.error };
    return { status: 'ok', filas: r.datos || [] };
}

/** Ídem para el histórico de plan de trabajo. */
function leerHistoricoPlanTrabajo(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    var esAdministrador = esAdmin(db, identidad.correo);
    var r = supabaseRPCEstricto('pdt_historico_plan_trabajo_listar', {
        p_correo: esAdministrador ? (body.correo || null) : identidad.correo
    });
    if (!r.ok) return { status: 'error', message: r.error };
    return { status: 'ok', filas: r.datos || [] };
}

/** Qué Sector puede ver cada gerente en el reporte de Actividades. Solo para administradores. */
function leerGerenteSector(identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var r = supabaseRPCEstricto('pdt_gerente_sector_listar', {});
    if (!r.ok) return { status: 'error', message: r.error };

    return { status: 'ok', gerentes: r.datos || [] };
}

/**
 * Guarda la lista de sectores de uno o más gerentes.
 * Carga: { gerentes: [ {gerente_correo, sectores: ["GASAS", ...]} ] }
 * Reemplazo completo por gerente, igual que `pdt_jerarquia_guardar` con los subordinados de
 * un jefe: cada entrada manda SU lista entera, no un cambio parcial.
 */
function guardarGerenteSector(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var guardados = [];
    var gerentes = body.gerentes || [];
    for (var i = 0; i < gerentes.length; i++) {
        var r = supabaseRPCEstricto('pdt_gerente_sector_guardar', {
            p_actor: identidad.correo,
            p_gerente: gerentes[i].gerente_correo,
            p_sectores: gerentes[i].sectores || []
        });
        if (!r.ok) {
            return { status: 'error', message: r.error, guardados: guardados };
        }
        guardados.push(gerentes[i].gerente_correo);
    }

    return { status: 'ok', guardados: guardados };
}

/** Lo que necesita la pantalla de administración: roles, catálogo de capacidades y usuarios. */
function leerRBAC(identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var roles = supabaseRPCEstricto('pdt_roles_admin', {});
    if (!roles.ok) return { status: 'error', message: roles.error };

    var capacidades = supabaseRPCEstricto('pdt_capacidades_admin', {});
    if (!capacidades.ok) return { status: 'error', message: capacidades.error };

    var usuarios = supabaseRPCEstricto('pdt_usuarios_admin', {});
    if (!usuarios.ok) return { status: 'error', message: usuarios.error };

    return {
        status: 'ok',
        roles: roles.datos || [],
        capacidades: capacidades.datos || [],
        usuarios: usuarios.datos || []
    };
}

/**
 * Guarda roles y borra los que se pidieron borrar.
 *
 * Carga: { roles: [ {clave, nombre, descripcion, orden, activo, hereda_de, capacidades[]} ],
 *          eliminar: ["clave"] }
 *
 * NO es atómico entre roles: cada uno es su propia llamada. Se para en el primero que falle y
 * devuelve qué alcanzó a guardar, en vez de fingir que no pasó nada. Un guardado parcial que
 * se puede ver y reintentar es más manejable que un «error» opaco tras el cual la mitad de los
 * cambios sí están puestos.
 *
 * El actor sale SIEMPRE de la identidad verificada. Postgres vuelve a comprobar que puede
 * administrar; que aquí ya se haya comprobado no lo hace redundante, lo hace defensa en dos
 * capas de la única operación que puede repartir permisos.
 */
function guardarRoles(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var guardados = [];
    var borrados = [];

    var roles = body.roles || [];
    for (var i = 0; i < roles.length; i++) {
        var r = supabaseRPCEstricto('pdt_rol_guardar', {
            p_actor: identidad.correo,
            p_rol: roles[i]
        });
        if (!r.ok) {
            return { status: 'error', message: r.error, guardados: guardados, borrados: borrados };
        }
        guardados.push(roles[i].clave);
    }

    // Los borrados van al final: si un rol se reasignó en este mismo envío, el reasignado ya
    // está puesto cuando le toca el turno al que se va, y Postgres deja de ver usuarios en él.
    var eliminar = body.eliminar || [];
    for (var j = 0; j < eliminar.length; j++) {
        var d = supabaseRPCEstricto('pdt_rol_eliminar', {
            p_actor: identidad.correo,
            p_clave: eliminar[j]
        });
        if (!d.ok) {
            return { status: 'error', message: d.error, guardados: guardados, borrados: borrados };
        }
        borrados.push(eliminar[j]);
    }

    return { status: 'ok', guardados: guardados, borrados: borrados };
}

/** Los flujos de revisión, activos e inactivos, con cuántas revisiones tiene cada uno. */
function leerFlujos(identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var flujos = supabaseRPCEstricto('pdt_flujos_revision_admin', {});
    if (!flujos.ok) return { status: 'error', message: flujos.error };

    return { status: 'ok', flujos: flujos.datos || [] };
}

/**
 * Guarda flujos de revisión y borra los que se pidieron borrar.
 *
 * Carga: { flujos: [ {clave, nombre, descripcion, ambito, permiso, activo, orden, resultados} ],
 *          eliminar: ["clave"] }
 *
 * Mismo patrón que `guardarRoles`: no es atómico entre flujos, se para en el primero que falle,
 * y el actor sale siempre de la identidad verificada.
 */
function guardarFlujos(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var guardados = [];
    var borrados = [];

    var flujos = body.flujos || [];
    for (var i = 0; i < flujos.length; i++) {
        var r = supabaseRPCEstricto('pdt_flujo_guardar', {
            p_actor: identidad.correo,
            p_flujo: flujos[i]
        });
        if (!r.ok) {
            return { status: 'error', message: r.error, guardados: guardados, borrados: borrados };
        }
        guardados.push(flujos[i].clave);
    }

    var eliminar = body.eliminar || [];
    for (var j = 0; j < eliminar.length; j++) {
        var d = supabaseRPCEstricto('pdt_flujo_eliminar', {
            p_actor: identidad.correo,
            p_clave: eliminar[j]
        });
        if (!d.ok) {
            return { status: 'error', message: d.error, guardados: guardados, borrados: borrados };
        }
        borrados.push(eliminar[j]);
    }

    return { status: 'ok', guardados: guardados, borrados: borrados };
}

/**
 * Guarda usuarios —con su conjunto de roles— y la jerarquía de quién ve a quién.
 *
 * Carga: { usuarios: [ {correo, nombre, activo, roles[]} ],
 *          jerarquia: [ {jefe, subordinados: []} ] }
 *
 * Los usuarios van antes que la jerarquía: un jefe nuevo tiene que existir como usuario antes
 * de que se le cuelgue gente debajo.
 */
function guardarUsuarios(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var guardados = [];

    var usuarios = body.usuarios || [];
    for (var i = 0; i < usuarios.length; i++) {
        var u = supabaseRPCEstricto('pdt_usuario_guardar', {
            p_actor: identidad.correo,
            p_usuario: usuarios[i]
        });
        if (!u.ok) {
            return { status: 'error', message: u.error, guardados: guardados };
        }
        guardados.push(usuarios[i].correo);
    }

    var jerarquia = body.jerarquia || [];
    for (var j = 0; j < jerarquia.length; j++) {
        var h = supabaseRPCEstricto('pdt_jerarquia_guardar', {
            p_actor: identidad.correo,
            p_jefe: jerarquia[j].jefe,
            p_subordinados: jerarquia[j].subordinados || []
        });
        if (!h.ok) {
            return { status: 'error', message: h.error, guardados: guardados };
        }
    }

    return { status: 'ok', guardados: guardados };
}

/* ══════════════════ Territorios: qué zona es de quién ══════════════════
 *
 * Igual que Roles/Jerarquía: vive solo en Postgres (`pdt_zona_educador`, `pdt_zona_cobertura`),
 * no en Sheets — necesita una pantalla para asignar sin editar una hoja a mano, y las
 * coberturas son temporales (piden fecha, no una celda de texto libre). Ver la migración
 * `20260722_pdt_territorios_y_estrategias.sql` para el porqué completo.
 */

/** Lo que necesita el panel de Administración: titulares de zona + coberturas vigentes. */
function leerTerritorios(identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var r = supabaseRPCEstricto('pdt_territorios_listar', { p_actor: identidad.correo });
    if (!r.ok) return { status: 'error', message: r.error };

    return {
        status: 'ok',
        titulares: (r.datos || {}).titulares || [],
        coberturas: (r.datos || {}).coberturas || [],
        excepcionesCliente: (r.datos || {}).excepciones_cliente || []
    };
}

/**
 * Asigna/quita titulares de zona y agrega/quita coberturas.
 *
 * Carga: { asignar: [{zona, educador_correo}], quitar_zona: ["001"],
 *          agregar_cobertura: [{zona, educador_correo, desde, hasta, motivo}],
 *          quitar_cobertura: ["uuid"],
 *          agregar_excepcion_cliente: [{cliente, educador_correo, desde, hasta, motivo}],
 *          quitar_excepcion_cliente: ["uuid"] }
 *
 * Igual que `guardarRoles`: no es atómico entre operaciones, se para en la primera que falle
 * y dice qué alcanzó a hacer — un error opaco tras el cual la mitad de los cambios sí están
 * puestos es peor que un parcial que se puede ver y reintentar.
 */
function guardarTerritorios(body, identidad) {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    if (!esAdmin(db, identidad.correo)) {
        return { status: 'error', message: 'Tu cuenta (' + identidad.correo + ') no tiene permisos de administrador.' };
    }

    var asignados = [];
    var asignar = body.asignar || [];
    for (var i = 0; i < asignar.length; i++) {
        var a = supabaseRPCEstricto('pdt_zona_asignar', {
            p_actor: identidad.correo,
            p_zona: asignar[i].zona,
            p_educador_correo: asignar[i].educador_correo
        });
        if (!a.ok) return { status: 'error', message: a.error, asignados: asignados };
        asignados.push(asignar[i].zona);
    }

    var quitarZona = body.quitar_zona || [];
    for (var j = 0; j < quitarZona.length; j++) {
        var q = supabaseRPCEstricto('pdt_zona_quitar', {
            p_actor: identidad.correo,
            p_zona: quitarZona[j]
        });
        if (!q.ok) return { status: 'error', message: q.error, asignados: asignados };
    }

    var coberturasAgregadas = [];
    var agregarCobertura = body.agregar_cobertura || [];
    for (var k = 0; k < agregarCobertura.length; k++) {
        var c = agregarCobertura[k];
        var ac = supabaseRPCEstricto('pdt_cobertura_agregar', {
            p_actor: identidad.correo,
            p_zona: c.zona,
            p_educador_correo: c.educador_correo,
            p_desde: c.desde || null,
            p_hasta: c.hasta || null,
            p_motivo: c.motivo || null
        });
        if (!ac.ok) return { status: 'error', message: ac.error, asignados: asignados, coberturas: coberturasAgregadas };
        coberturasAgregadas.push((ac.datos || {}).id);
    }

    var quitarCobertura = body.quitar_cobertura || [];
    for (var l = 0; l < quitarCobertura.length; l++) {
        var qc = supabaseRPCEstricto('pdt_cobertura_quitar', {
            p_actor: identidad.correo,
            p_id: quitarCobertura[l]
        });
        if (!qc.ok) return { status: 'error', message: qc.error, asignados: asignados, coberturas: coberturasAgregadas };
    }

    var excepcionesAgregadas = [];
    var agregarExcepcion = body.agregar_excepcion_cliente || [];
    for (var m = 0; m < agregarExcepcion.length; m++) {
        var e = agregarExcepcion[m];
        var ae = supabaseRPCEstricto('pdt_cliente_excepcion_agregar', {
            p_actor: identidad.correo,
            p_cliente: e.cliente,
            p_educador_correo: e.educador_correo,
            p_desde: e.desde || null,
            p_hasta: e.hasta || null,
            p_motivo: e.motivo || null
        });
        if (!ae.ok) {
            return {
                status: 'error', message: ae.error, asignados: asignados,
                coberturas: coberturasAgregadas, excepciones: excepcionesAgregadas
            };
        }
        excepcionesAgregadas.push((ae.datos || {}).id);
    }

    var quitarExcepcion = body.quitar_excepcion_cliente || [];
    for (var n = 0; n < quitarExcepcion.length; n++) {
        var qe = supabaseRPCEstricto('pdt_cliente_excepcion_quitar', {
            p_actor: identidad.correo,
            p_id: quitarExcepcion[n]
        });
        if (!qe.ok) {
            return {
                status: 'error', message: qe.error, asignados: asignados,
                coberturas: coberturasAgregadas, excepciones: excepcionesAgregadas
            };
        }
    }

    return {
        status: 'ok', asignados: asignados,
        coberturas: coberturasAgregadas, excepciones: excepcionesAgregadas
    };
}

/**
 * Admin por la hoja "Admins" (histórico) O por Supabase (fuente nueva, la que se administra
 * desde ahí en vez de editando la hoja). Cualquiera de las dos basta — así los admins que ya
 * estaban dados de alta en Sheets no pierden acceso el día que Supabase esté caído.
 */
function esAdmin(db, correo) {
    if (leerAdmins(db).indexOf(String(correo || '').toLowerCase()) !== -1) return true;
    return esAdminSupabase(correo);
}

/** Nunca lanza: si Supabase no responde, este lado del OR simplemente da 'no'. */
function esAdminSupabase(correo) {
    if (!correo) return false;
    try {
        var resp = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/pdt_es_admin', {
            method: 'post',
            contentType: 'application/json',
            headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY },
            payload: JSON.stringify({ p_correo: correo }),
            muteHttpExceptions: true
        });
        if (resp.getResponseCode() !== 200) return false;
        return resp.getContentText() === 'true';
    } catch (err) {
        Logger.log('esAdminSupabase falló: %s', err);
        return false;
    }
}

/**
 * Inserta o actualiza filas buscando por la columna A (id).
 * columnasPreservadas: nombres cuyo valor existente NO se pisa si llega vacío.
 */
function upsert(hoja, encabezados, filas, columnasPreservadas) {
    if (filas.length === 0) return;

    var indiceFila = mapaDeIds(hoja);
    var nuevas = [];

    var indicesPreservados = (columnasPreservadas || []).map(function (nombre) {
        return encabezados.indexOf(nombre);
    });

    filas.forEach(function (fila) {
        var numeroFila = indiceFila[fila.id];

        if (numeroFila) {
            var rango = hoja.getRange(numeroFila, 1, 1, encabezados.length);
            var actuales = rango.getValues()[0];

            indicesPreservados.forEach(function (i) {
                if (i >= 0 && !fila.valores[i] && actuales[i]) fila.valores[i] = actuales[i];
            });

            rango.setValues([fila.valores]);
        } else {
            nuevas.push(fila.valores);
        }
    });

    if (nuevas.length > 0) {
        hoja.getRange(hoja.getLastRow() + 1, 1, nuevas.length, encabezados.length)
            .setValues(nuevas);
    }
}

/**
 * Fila de UN id, sin traer la columna entera al script.
 *
 * `mapaDeIds` está pensado para `upsert()`: ahí SÍ conviene leer la columna en bloque una sola
 * vez para resolver decenas de filas de golpe. Pero `subirEvidencia` busca un solo id, y con
 * miles de actividades acumuladas, traer y recorrer la columna completa en cada subida es
 * justo el tipo de operación que se vuelve más lenta con cada mes que pasa. `TextFinder` hace
 * la búsqueda del lado de Sheets, sin mandar los datos al script.
 */
function filaPorId(hoja, id) {
    if (!id || hoja.getLastRow() < 2) return null;

    var encontrada = hoja.getRange(2, 1, hoja.getLastRow() - 1, 1)
        .createTextFinder(String(id))
        .matchEntireCell(true)
        .findNext();

    return encontrada ? encontrada.getRow() : null;
}

/** id -> número de fila. Una sola lectura en bloque; leer fila por fila es lentísimo. */
function mapaDeIds(hoja) {
    var mapa = {};
    if (hoja.getLastRow() < 2) return mapa;

    var ids = hoja.getRange(2, 1, hoja.getLastRow() - 1, 1).getValues();
    ids.forEach(function (f, i) {
        var id = String(f[0]).trim();
        if (id) mapa[id] = i + 2;
    });
    return mapa;
}

/** Documento donde viven las visitas (el que tiene pegado este script, salvo config). */
function libroVisitas() {
    if (SHEET_VISITAS_ID) return SpreadsheetApp.openById(SHEET_VISITAS_ID);

    var ss = SpreadsheetApp.getActive();
    if (!ss) {
        throw new Error(
            'Este script no está pegado a ninguna hoja de cálculo. ' +
            'Pon el ID del documento de visitas en SHEET_VISITAS_ID.'
        );
    }
    return ss;
}

function obtenerHoja(nombre, encabezados) {
    var ss = libroVisitas();
    var hoja = ss.getSheetByName(nombre);

    if (!hoja) {
        hoja = ss.insertSheet(nombre);
        hoja.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight('bold');
        hoja.setFrozenRows(1);
        return hoja;
    }

    // Hoja vacía preexistente: se le ponen los encabezados y listo.
    if (hoja.getLastRow() === 0) {
        hoja.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight('bold');
        hoja.setFrozenRows(1);
        return hoja;
    }

    var anchoActual = hoja.getLastColumn();
    var actuales = hoja.getRange(1, 1, 1, Math.max(anchoActual, 1)).getValues()[0];

    // Las columnas que ya existen tienen que coincidir en NOMBRE y POSICIÓN. Si no,
    // escribir aquí metería datos en la columna equivocada: mejor romper con un mensaje
    // que diga exactamente qué hacer.
    for (var i = 0; i < Math.min(actuales.length, encabezados.length); i++) {
        if (String(actuales[i]).trim() !== encabezados[i]) {
            throw new Error(
                'La pestaña "' + nombre + '" tiene otras columnas: en la posición ' + (i + 1) +
                ' se esperaba "' + encabezados[i] + '" y hay "' + actuales[i] + '". ' +
                'Esto pasa al venir de la versión anterior, donde la columna "fecha" era una sola. ' +
                'Renómbrala a "' + nombre + '_anterior" y vuelve a sincronizar: el script creará ' +
                'la pestaña nueva con el formato correcto y tus datos viejos quedan intactos al lado.'
            );
        }
    }

    // Coincide hasta donde llega, pero le faltan columnas del final: se AGREGAN en vez de
    // tronar. Así, añadir un campo más adelante no obliga a rehacer la hoja.
    if (actuales.length < encabezados.length) {
        var nuevas = encabezados.slice(actuales.length);
        hoja.getRange(1, actuales.length + 1, 1, nuevas.length)
            .setValues([nuevas]).setFontWeight('bold');
    }
    return hoja;
}

// ---------- EVIDENCIAS ----------

/**
 * Guarda un archivo (imagen o PDF) en Drive y escribe su URL en la fila hija.
 * Va en su propia petición: las evidencias se suben cuando hay señal, que puede ser
 * días después de registrar la actividad.
 */
function subirEvidencia(body) {
    if (!body.id_actividad) return { status: 'error', message: 'falta id_actividad' };
    if (!body.datos) return { status: 'error', message: 'falta el archivo' };

    var blob = Utilities.newBlob(
        Utilities.base64Decode(body.datos),
        body.mimeType || 'application/octet-stream',
        body.nombre || (body.id_actividad + '.bin')
    );

    var archivo = carpetaDeCliente(body.cliente).createFile(blob);

    // Muchos dominios de Workspace bloquean compartir "cualquiera con el enlace". Si pasa,
    // el archivo igual queda guardado y visible dentro del dominio: no vale la pena tirar
    // la subida por esto (la PWA ya borró su copia local al recibir el ok).
    try {
        archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (err) {
        console.warn('No se pudo abrir el enlace público, queda restringido al dominio: ' + err);
    }

    var url = archivo.getUrl();

    var hoja = obtenerHoja(HOJA_ACTIVIDADES, ENCABEZADOS_ACTIVIDADES);
    var fila = filaPorId(hoja, body.id_actividad);
    var columna = ENCABEZADOS_ACTIVIDADES.indexOf('evidencia_url') + 1;

    if (fila) {
        hoja.getRange(fila, columna).setValue(url);
    }
    // Si la fila aún no existe (la visita no se ha sincronizado), no pasa nada:
    // la app guarda la URL y la manda en el próximo upsert.

    return { status: 'ok', id_actividad: body.id_actividad, url: url, fila_actualizada: !!fila };
}

/**
 * Carpeta raíz de evidencias.
 *
 * Con el permiso "drive.file" el script solo alcanza lo que él mismo creó, así que NO se puede
 * buscar por nombre en el Drive (getFoldersByName no vería nada y crearía una carpeta nueva en
 * cada subida). Se crea una vez y se guarda su id.
 */
function carpetaRaizEvidencias() {
    var props = PropertiesService.getScriptProperties();
    var id = CARPETA_EVIDENCIAS_ID || props.getProperty(PROP_CARPETA);

    if (id) {
        try {
            return DriveApp.getFolderById(id);
        } catch (err) {
            if (CARPETA_EVIDENCIAS_ID) {
                throw new Error(
                    'No se puede abrir la carpeta ' + CARPETA_EVIDENCIAS_ID + '. Con el permiso ' +
                    '"drive.file" el script solo alcanza carpetas que creó él mismo. Deja ' +
                    'CARPETA_EVIDENCIAS_ID vacío y deja que la cree; luego muévela dentro de ' +
                    'tu carpeta "Evidencias". Detalle: ' + err
                );
            }
            // La carpeta recordada se borró o se movió a una unidad compartida: se recrea.
            props.deleteProperty(PROP_CARPETA);
        }
    }

    var carpeta = DriveApp.createFolder(NOMBRE_CARPETA_EVIDENCIAS);
    props.setProperty(PROP_CARPETA, carpeta.getId());
    return carpeta;
}

/**
 * Subcarpeta por cliente, dentro de la raíz. Su id también se recuerda: sin eso habría que
 * listar, y con drive.file eso no es de fiar.
 */
function carpetaDeCliente(cliente) {
    var raiz = carpetaRaizEvidencias();

    var nombre = String(cliente || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!nombre) nombre = 'Sin cliente';

    var props = PropertiesService.getScriptProperties();
    var clave = PROP_CLIENTE + nombre;
    var id = props.getProperty(clave);

    if (id) {
        try {
            return DriveApp.getFolderById(id);
        } catch (err) {
            props.deleteProperty(clave); // se borró o se movió: se recrea abajo
        }
    }

    // Red de seguridad por si se perdieron las propiedades: la raíz sí la creó el script,
    // así que listar SUS hijas suele funcionar aun con drive.file. Si no, se crea y ya.
    try {
        var existentes = raiz.getFoldersByName(nombre);
        if (existentes.hasNext()) {
            var encontrada = existentes.next();
            props.setProperty(clave, encontrada.getId());
            return encontrada;
        }
    } catch (err) {
        // sin permiso para listar: se crea directo
    }

    var carpeta = raiz.createFolder(nombre);
    props.setProperty(clave, carpeta.getId());
    return carpeta;
}

// ---------- HERRAMIENTAS DEL EDITOR ----------
// Estas dos no las llama la PWA: se corren a mano desde el editor de Apps Script.

/**
 * Ejecuta esta función UNA vez desde el editor para aceptar los permisos de Drive.
 * Sin esto, la app publicada falla al subir evidencias aunque el código esté bien.
 *
 * Hace de verdad la operación que falla en campo (crear un archivo), porque un permiso de
 * Drive de SOLO LECTURA alcanza para encontrar la carpeta pero no para escribir en ella:
 * si solo se listara, esto pasaría y la subida real seguiría rota.
 */
function autorizar() {
    var libro = libroVisitas();
    Logger.log('Visitas en: "%s"', libro.getName());

    var raiz = carpetaRaizEvidencias();
    Logger.log('Carpeta raíz: "%s"', raiz.getName());
    Logger.log('  url: %s', raiz.getUrl());
    Logger.log('  👉 Muévela DENTRO de tu carpeta "Evidencias". Solo una vez: el id no cambia');
    Logger.log('     y el script no pierde el acceso. Déjala en Mi unidad, no en una unidad');
    Logger.log('     compartida.');

    var carpeta = carpetaDeCliente('PRUEBA DE PERMISOS');
    Logger.log('Subcarpeta de cliente: "%s" (se crea una por cliente)', carpeta.getName());

    var prueba = carpeta.createFile(
        Utilities.newBlob('prueba de permisos', 'text/plain', 'prueba-permisos.txt')
    );
    Logger.log('✅ Escritura en Drive OK (archivo de prueba creado).');

    try {
        prueba.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        Logger.log('✅ Enlace público OK.');
    } catch (err) {
        Logger.log('⚠ El dominio no permite enlaces públicos; las evidencias quedarán ' +
                   'visibles solo dentro del dominio. La subida igual funciona.');
    }

    // Limpiar es cortesía, no parte de lo que la PWA necesita: subir solo usa createFile +
    // setSharing + getUrl, y esos ya pasaron. En unidades compartidas setTrashed suele fallar
    // aunque escribir sí funcione, y no vale la pena reprobar por eso.
    try {
        prueba.setTrashed(true);
        carpeta.setTrashed(true);
        PropertiesService.getScriptProperties().deleteProperty(PROP_CLIENTE + 'PRUEBA DE PERMISOS');
    } catch (err) {
        Logger.log('⚠ No se pudo borrar lo de prueba (%s). Bórralo a mano: %s',
                   err.message, carpeta.getUrl());
    }

    Logger.log('✅ Todo listo. Ya puedes crear la NUEVA VERSIÓN de la implementación.');
}

/**
 * Corre ESTA función (no "autorizar" ni "revisarConfiguracion") para activar el permiso de
 * conexión externa. Apps Script solo pide un permiso cuando la ejecución REALMENTE lo usa;
 * ni "autorizar" (solo toca Drive) ni "revisarConfiguracion" (solo lee Sheets) llaman a
 * UrlFetchApp, así que ejecutarlas nunca dispara el consentimiento de este permiso, aunque
 * ya esté listado en el manifiesto. Ver el paso 4b de arriba.
 */
function probarConexionExterna() {
    var resp = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/pdt_es_admin', {
        method: 'post',
        contentType: 'application/json',
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY },
        payload: JSON.stringify({ p_correo: 'nadie@degasa.com' }),
        muteHttpExceptions: true
    });
    Logger.log('Código HTTP: %s', resp.getResponseCode());
    Logger.log('Respuesta: %s', resp.getContentText());
    if (resp.getResponseCode() === 200) {
        Logger.log('✅ Conexión externa OK. Ya puedes crear la NUEVA VERSIÓN de la implementación.');
    } else {
        Logger.log('⚠ Se pudo conectar (el permiso ya quedó autorizado) pero Supabase no ' +
                   'respondió 200 — revisa la URL/clave si esto no es solo una prueba.');
    }
}

/**
 * Diagnóstico: revisa que los catálogos se lean bien y avisa si alguna pestaña de captura
 * choca con una que ya exista. No escribe nada.
 */
function revisarConfiguracion() {
    var db = SpreadsheetApp.openById(SHEET_DB_ID);
    Logger.log('Catálogos desde: "%s"', db.getName());
    Logger.log('  clientes:   %s', leerClientes(db).length);
    Logger.log('  sectores:   %s  -> %s', leerSectores(db).length, leerSectores(db).join(', '));
    Logger.log('  educadores: %s', leerEducadores(db).length);
    Logger.log('  materiales: %s', leerMateriales(db).length);

    var libro = libroVisitas();
    Logger.log('Visitas hacia: "%s"', libro.getName());

    [
        [HOJA_VISITAS, ENCABEZADOS_VISITAS], [HOJA_ACTIVIDADES, ENCABEZADOS_ACTIVIDADES],
        [HOJA_MATERIALES_CAPTURA, ENCABEZADOS_MATERIALES_CAPTURA], [HOJA_EVENTOS, ENCABEZADOS_EVENTOS],
        [HOJA_ESTRATEGIAS, ENCABEZADOS_ESTRATEGIAS]
    ].forEach(function (par) {
            var hoja = libro.getSheetByName(par[0]);
            if (!hoja) {
                Logger.log('  "%s": no existe, se creará sola. OK.', par[0]);
                return;
            }
            try {
                obtenerHoja(par[0], par[1]);
                Logger.log('  "%s": ya existe con el formato correcto. OK.', par[0]);
            } catch (err) {
                Logger.log('  "%s": ⚠ %s', par[0], err.message);
            }
        });
}

// ---------- MIGRACIÓN ÚNICA: Estrategias de la hoja → Supabase ----------

/**
 * Ejecutar UNA vez a mano desde el editor de Apps Script (Ejecutar → migrarEstrategiasASupabase).
 *
 * La Fase 3 movió Estrategias a Supabase pero no copió lo que ya vivía en la hoja "Estrategias",
 * así que `pdt_estrategias` quedó vacía y la app dejó de mostrarlas. Es seguro repetirla: solo
 * inserta las estrategias que Supabase aún no tiene y nunca pisa las que ya existen (pueden
 * haberse editado en la app), y el tránsito de etapa solo se siembra para las recién insertadas.
 */
function migrarEstrategiasASupabase() {
    var clave = claveServicioSupabase();
    if (!clave) throw new Error('Falta la propiedad de script con la clave de servicio de Supabase.');

    var hoja = obtenerHoja(HOJA_ESTRATEGIAS, ENCABEZADOS_ESTRATEGIAS);
    if (hoja.getLastRow() < 2) { Logger.log('La hoja Estrategias está vacía: nada que migrar.'); return; }

    var datos = hoja.getRange(2, 1, hoja.getLastRow() - 1, ENCABEZADOS_ESTRATEGIAS.length).getValues();
    var filas = [];
    var etapas = [];
    datos.forEach(function (fila) {
        var o = {};
        ENCABEZADOS_ESTRATEGIAS.forEach(function (col, i) { o[col] = fila[i]; });
        var id = String(o.id || '').trim();
        var cliente = String(o.cliente || '').trim();
        if (!id || !cliente) return;

        var productos = String(o.productos || '').split(';')
            .map(function (s) { return s.trim(); }).filter(Boolean);
        var etapa = String(o.etapa || '').trim() || null;
        var actualizado = o.actualizado ? new Date(o.actualizado).toISOString() : new Date().toISOString();

        filas.push({
            id: id, cliente: cliente,
            sector: String(o.sector || '').trim() || null,
            grupo_articulo: String(o.grupo_articulo || '').trim() || null,
            etapa: etapa,
            proyecto: String(o.proyecto || '').trim() || null,
            productos: productos,
            observaciones: String(o.observaciones || '').trim() || null,
            actualizado: actualizado,
            actualizado_por: String(o.actualizado_por || '').trim() || null,
            actualizado_correo: String(o.actualizado_correo || '').trim().toLowerCase() || null
        });
        if (etapa) {
            etapas.push({
                id_estrategia: id, etapa: etapa, momento: actualizado,
                actor_correo: String(o.actualizado_correo || '').trim().toLowerCase() || null,
                actor_nombre: String(o.actualizado_por || '').trim() || null
            });
        }
    });

    var cabeceras = { apikey: clave, Authorization: 'Bearer ' + clave };

    // Solo se insertan las que Supabase aún no tiene: lo que ya existe puede haberse editado en
    // la app desde la migración, y la hoja tiene el valor viejo. Nunca se pisa. Se pagina porque
    // PostgREST corta cada respuesta en 1000 filas.
    var existentes = {};
    for (var desde = 0; ; desde += 1000) {
        var pag = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/pdt_estrategias?select=id', {
            headers: Object.assign({ Range: desde + '-' + (desde + 999), 'Range-Unit': 'items' }, cabeceras),
            muteHttpExceptions: true
        });
        var ids = JSON.parse(pag.getContentText() || '[]');
        ids.forEach(function (r) { existentes[r.id] = true; });
        if (ids.length < 1000) break;
    }

    var porInsertar = filas.filter(function (f) { return !existentes[f.id]; });
    if (porInsertar.length) {
        var r1 = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/pdt_estrategias?on_conflict=id', {
            method: 'post', contentType: 'application/json',
            headers: Object.assign({ Prefer: 'resolution=ignore-duplicates,return=minimal' }, cabeceras),
            payload: JSON.stringify(porInsertar), muteHttpExceptions: true
        });
        if (r1.getResponseCode() >= 300) throw new Error('pdt_estrategias: ' + r1.getContentText());
    }

    // Histórico: solo para las recién insertadas.
    var nuevasIds = {};
    porInsertar.forEach(function (f) { nuevasIds[f.id] = true; });
    var nuevas = etapas.filter(function (e) { return nuevasIds[e.id_estrategia]; });
    if (nuevas.length) {
        var r2 = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/pdt_estrategia_etapas', {
            method: 'post', contentType: 'application/json',
            headers: Object.assign({ Prefer: 'return=minimal' }, cabeceras),
            payload: JSON.stringify(nuevas), muteHttpExceptions: true
        });
        if (r2.getResponseCode() >= 300) throw new Error('pdt_estrategia_etapas: ' + r2.getContentText());
    }

    Logger.log('Hoja: %s estrategias. Insertadas: %s (ya existían: %s). Histórico sembrado: %s.',
               filas.length, porInsertar.length, filas.length - porInsertar.length, nuevas.length);
}
