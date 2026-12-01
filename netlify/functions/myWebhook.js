const { google } = require("googleapis");

const auth = new google.auth.JWT(
  process.env.GOOGLE_CLIENT_EMAIL,
  null,
  (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  ["https://www.googleapis.com/auth/spreadsheets"]
);

const sheets = google.sheets({ version: "v4", auth });

function toArgentinaParts(isoString) {
  const dateObj = new Date(isoString);
  if (Number.isNaN(dateObj.getTime())) {
    return { fechaAR: "", horaAR: "" };
  }

  const parts = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    fechaAR: `${map.day}/${map.month}/${map.year}`,
    horaAR: `${map.hour}:${map.minute}:${map.second}`,
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ code: "405", msg: "Method Not Allowed" }),
    };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const records = Array.isArray(body.records)
      ? body.records
      : Array.isArray(body?.payload?.records)
      ? body.payload.records
      : [];

    if (records.length === 0) {
      return {
        statusCode: 200,
        body: JSON.stringify({ code: "200", msg: "success", inserted: 0 }),
      };
    }

    const spreadsheetId = process.env.SPREADSHEET_ID;
    const sheetName = process.env.TARGET_SHEET_NAME || "BD_Fichadas";

    const existingRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${sheetName}!F:G`,
    });

    const existingRows = (existingRes.data.values || []).slice(-300);
    const seenUuids = new Set(existingRows.map((r) => r[0]).filter(Boolean));
    const seenKeys = new Set(existingRows.map((r) => r[1]).filter(Boolean));

    const rowsToAppend = [];

    for (const rec of records) {
      const workno = String(rec?.employee?.workno || "").trim();
      const checkTime = String(rec?.check_time || "").trim();
      const firstName = String(rec?.employee?.first_name || "").trim();
      const lastName = String(rec?.employee?.last_name || "").trim();
      const fullName = `${firstName} ${lastName}`.trim();
      const uuid = String(rec?.uuid || "").trim();
      const uniqueKey = `${workno}_${checkTime}`;

      if ((uuid && seenUuids.has(uuid)) || seenKeys.has(uniqueKey)) {
        continue;
      }

      if (uuid) seenUuids.add(uuid);
      seenKeys.add(uniqueKey);

      const { fechaAR, horaAR } = toArgentinaParts(checkTime);

      rowsToAppend.push([
        fechaAR,
        horaAR,
        Number(workno) || workno,
        fullName,
        checkTime,
        uuid,
        uniqueKey,
      ]);
    }

    if (rowsToAppend.length > 0) {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${sheetName}!A:G`,
        valueInputOption: "USER_ENTERED",
        insertDataOption: "INSERT_ROWS",
        requestBody: {
          values: rowsToAppend,
        },
      });
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        code: "200",
        msg: "success",
        inserted: rowsToAppend.length,
        ignoredDuplicates: records.length - rowsToAppend.length,
      }),
    };
  } catch (error) {
    console.error("Error procesando webhook CrossChex:", error);
    return {
      statusCode: 500,
      body: JSON.stringify({ code: "500", msg: error.message }),
    };
  }
};
