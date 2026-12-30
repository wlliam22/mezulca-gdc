// Vercel Serverless Function: GET /api/tasa
async function desdeBCV() {
    const r = await fetch('https://bcv.org.ve/', {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MezulcaGDC/1.0)' },
        signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) throw new Error('bcv.org.ve ' + r.status);
    const html = await r.text();
    const bloqueDolar = html.match(
        /<div\b(?=[^>]*\bid=["']dolar["'])[^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/i
    );
    const usd = bloqueDolar?.[1].match(
        /<strong\b[^>]*class=["'][^"']*\bstrong-tb\b[^"']*["'][^>]*>\s*([\d.,]+)\s*<\/strong>/i
    );
    if (!usd) throw new Error('No se encontró la tasa USD en el HTML del BCV');

    const tasa = Number(usd[1].replace(/\./g, '').replace(',', '.'));
    if (!(tasa > 0)) throw new Error('Tasa BCV inválida');
    const fecha = html.match(
        /Fecha\s+Valor:\s*<span\b[^>]*\bcontent=["']([^"']+)["']/i
    );
    return { tasa, fechaFuente: fecha?.[1] || null, fuente: 'bcv.org.ve' };
}

async function desdeJustCarlux() {
    const r = await fetch('https://bcv.justcarlux.dev/api/v1/rates');
    if (!r.ok) throw new Error('justcarlux ' + r.status);
    const d = await r.json();
    const tasa = parseFloat(d?.rates?.usd);
    if (!(tasa > 0)) throw new Error('tasa inválida');
    return {
        tasa,
        fechaFuente: d.updatedAt ? new Date(d.updatedAt).toISOString() : null,
        fuente: 'bcv.justcarlux.dev'
    };
}

async function desdeDolarApi() {
    const r = await fetch('https://ve.dolarapi.com/v1/dolares/oficial');
    if (!r.ok) throw new Error('dolarapi ' + r.status);
    const d = await r.json();
    const tasa = parseFloat(d.promedio);
    if (!(tasa > 0)) throw new Error('tasa inválida');
    return { tasa, fechaFuente: d.fechaActualizacion || null, fuente: 'dolarapi (respaldo)' };
}

module.exports = async (req, res) => {
    const fuentes = [
        { nombre: 'bcv.org.ve', consultar: desdeBCV },
        { nombre: 'justcarlux', consultar: desdeJustCarlux },
        { nombre: 'dolarapi', consultar: desdeDolarApi }
    ];

    for (const fuente of fuentes) {
        try {
            const data = await fuente.consultar();
            res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
            return res.status(200).json(data);
        } catch (error) {
            console.warn(`${fuente.nombre} falló:`, error.message);
        }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'No se pudo obtener la tasa' });
};