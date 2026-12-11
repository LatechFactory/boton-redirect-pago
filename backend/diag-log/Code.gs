/**
 * Registro de diagnostico de la funcion pisol/payment-method-checker.
 *
 * Se pega en la planilla de Google: Extensiones > Apps Script. Cada consulta que
 * recibe el backend agrega una fila en la hoja "log". No guarda datos de la clienta:
 * solo tienda, pedido, resultado, tiempos y navegador.
 *
 * Instalacion:
 * 1. Reemplazar PEGAR_ACA_EL_SECRETO por el valor de DIAG_LOG_SECRET de backend/.env.
 * 2. Implementar > Nueva implementacion > Tipo: Aplicacion web.
 *    Ejecutar como: Yo. Quien tiene acceso: Cualquier persona.
 * 3. Copiar la URL de la aplicacion web (termina en /exec) en DIAG_LOG_URL de backend/.env.
 */

const SECRET = "PEGAR_ACA_EL_SECRETO";
const SHEET_NAME = "log";
const TIMEZONE = "America/Argentina/Buenos_Aires";

const COLUMNS = [
  ["fecha", null],
  ["tienda", "tienda"],
  ["pedido", "pedido"],
  ["confirmacion", "confirmacion"],
  ["id_recibido", "orderIdRecibido"],
  ["http", "http"],
  ["motivo", "motivo"],
  ["intentos", "intentos"],
  ["ms", "ms"],
  ["estado_pago", "estado"],
  ["metodos_pago", "gateways"],
  ["show", "show"],
  ["modo", "modo"],
  ["reintento", "reintento"],
  ["origen", "origen"],
  ["navegador", "navegador"],
];

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.secret !== SECRET) return ContentService.createTextOutput("forbidden");

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(COLUMNS.map(([title]) => title));
      sheet.setFrozenRows(1);
    }

    const row = data.row || {};
    const fecha = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm:ss");
    sheet.appendRow(
      COLUMNS.map(([, key]) => {
        if (key === null) return fecha;
        const value = row[key];
        return value === undefined || value === null ? "" : String(value);
      })
    );
    return ContentService.createTextOutput("ok");
  } catch (err) {
    return ContentService.createTextOutput("error");
  }
}
