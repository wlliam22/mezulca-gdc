import { formatFechaConAnio } from '../utils/dateUtils.js';
import { round2 } from '../utils/currencyUtils.js';

const CABECERAS = [
    'Tipo de movimiento',
    'Número de cotización',
    'Cliente',
    'Fecha de emisión / pago',
    'Fecha de vencimiento',
    'Deuda Bs',
    'Deuda USD',
    'Abono USD',
    'Saldo USD',
    'Estado / método de pago',
    'Abono Bs',
    'Tasa BCV'
];

function filasReporte({ cotizaciones, abonos }) {
    const abonosPorCotizacion = new Map();
    abonos.forEach(abono => {
        const lista = abonosPorCotizacion.get(abono.cotizacionId) || [];
        lista.push(abono);
        abonosPorCotizacion.set(abono.cotizacionId, lista);
    });

    return cotizaciones.flatMap(cot => {
        const pagos = abonosPorCotizacion.get(cot.id) || [];
        const totalAbonado = pagos.length
            ? round2(pagos.reduce((suma, pago) => suma + (Number(pago.montoUSD ?? pago.montoAbonadoUSD) || 0), 0))
            : Number(cot.montoPagadoUSD) || 0;
        const deuda = Number(cot.montoDeudaUSD) || 0;
        const saldo = cot.estatus === 'Pagado' ? 0 : Math.max(0, round2(deuda - totalAbonado));
        const filas = [[
            'Cotización',
            cot.numeroFactura || '',
            cot.clienteNombre || '',
            formatFechaConAnio(cot.fechaEmision),
            formatFechaConAnio(cot.fechaVencimiento),
            Number(cot.montoDeudaBs) || 0,
            deuda,
            totalAbonado,
            saldo,
            cot.estatus || '',
            '',
            Number(cot.tasaBCV) || 0
        ]];

        pagos.forEach(pago => filas.push([
            'Abono',
            cot.numeroFactura || '',
            cot.clienteNombre || '',
            formatFechaConAnio(pago.fechaAbono || pago.fecha),
            '',
            '',
            '',
            Number(pago.montoUSD ?? pago.montoAbonadoUSD) || 0,
            '',
            pago.metodoPago || '',
            Number(pago.montoBs) || 0,
            Number(pago.tasaBCV) || 0
        ]));
        return filas;
    });
}

function filasExportacion(reporte) {
    return [CABECERAS, ...filasReporte(reporte)];
}

function nombreArchivo(referencia, extension) {
    const seguro = String(referencia || 'reporte')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toLowerCase() || 'reporte';
    return `control_creditos_${seguro}.${extension}`;
}

export function exportarReporteCSV(reporte) {
    const contenido = filasExportacion(reporte)
        .map(fila => fila.map(valor => {
            const texto = String(valor ?? '');
            return `"${texto.replace(/"/g, '""')}"`;
        }).join(';'))
        .join('\r\n');
    const blob = new Blob(['\uFEFF', contenido], { type: 'text/csv;charset=utf-8' });
    descargar(blob, nombreArchivo(reporte.referencia, 'csv'));
}

export function exportarReporteXLSX(reporte) {
    const xlsx = window.XLSX;
    if (!xlsx) throw new Error('No se pudo cargar el módulo de exportación Excel');

    const filas = filasExportacion(reporte);
    const hoja = xlsx.utils.aoa_to_sheet(filas);
    hoja['!cols'] = CABECERAS.map((cabecera, index) => ({
        wch: Math.min(32, Math.max(14, cabecera.length, ...filas.slice(1).map(fila => String(fila[index] ?? '').length)))
    }));
    const libro = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(libro, hoja, 'Control de créditos');
    xlsx.writeFile(libro, nombreArchivo(reporte.referencia, 'xlsx'));
}

export function crearReportePDF(reporte) {
    const JsPDF = window.jspdf?.jsPDF;
    if (!JsPDF) throw new Error('No se pudo cargar el módulo de exportación PDF');

    const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    if (typeof doc.autoTable !== 'function') {
        throw new Error('No se pudo cargar la tabla para el reporte PDF');
    }

    doc.setFontSize(15);
    doc.setFont('helvetica', 'bold');
    doc.text(`Control de créditos - ${reporte.referencia || 'Reporte'}`, 14, 15);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Generado: ${formatFechaConAnio(new Date())}`, 14, 22);

    const filas = filasExportacion(reporte);
    doc.autoTable({
        head: [filas[0]],
        body: filas.slice(1).map(fila => fila.map(valor =>
            typeof valor === 'number' ? valor.toFixed(2) : String(valor ?? '')
        )),
        startY: 28,
        margin: { left: 10, right: 10 },
        styles: { fontSize: 6, cellPadding: 1.5, overflow: 'linebreak' },
        headStyles: { fillColor: [31, 41, 55], textColor: 255 },
        theme: 'striped',
        horizontalPageBreak: true,
        horizontalPageBreakRepeat: 0
    });

    return doc.output('blob');
}

export function prepararReporteWhatsAppWeb(reporte) {
    const blob = crearReportePDF(reporte);
    const archivo = nombreArchivo(reporte.referencia, 'pdf');
    const mensaje = `Reporte de créditos: ${reporte.referencia || 'Reporte'}. Adjunto el archivo PDF.`;
    const enlaceWhatsApp = document.createElement('a');
    enlaceWhatsApp.href = `https://web.whatsapp.com/send?text=${encodeURIComponent(mensaje)}`;
    enlaceWhatsApp.target = '_blank';
    enlaceWhatsApp.rel = 'noopener noreferrer';
    document.body.appendChild(enlaceWhatsApp);
    enlaceWhatsApp.click();
    enlaceWhatsApp.remove();
    descargar(blob, archivo);
}

function descargar(blob, archivo) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = archivo;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
