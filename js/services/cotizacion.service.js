import { db } from '../config/firebase-config.js';
import {
    collection,
    addDoc,
    getDocs,
    getDoc,
    query,
    where,
    onSnapshot,
    doc,
    updateDoc,
    serverTimestamp
} from 'firebase/firestore';
import { calcularDiasVencidos, getHoy, getMesActual, sumarDias } from '../utils/dateUtils.js';
import { round2 } from '../utils/currencyUtils.js';
import { obtenerTasaBCV } from './bcv.service.js';

const COLLECTION_NAME = "cotizaciones";
export const DIAS_CREDITO = 5;

function normalizarNumeroFactura(numeroFactura) {
    return String(numeroFactura || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLocaleLowerCase('es');
}

async function existeNumeroFacturaActivo(numeroFactura) {
    const numeroNormalizado = normalizarNumeroFactura(numeroFactura);
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    ));

    return snapshot.docs.some(docSnap =>
        normalizarNumeroFactura(docSnap.data().numeroFactura) === numeroNormalizado
    );
}

export function calcularEstatus(cot) {
    if (cot.pagadaManual) return "Pagado";
    const saldo = round2((Number(cot.montoDeudaUSD) || 0) - (Number(cot.montoPagadoUSD) || 0));
    if (saldo <= 0) return "Pagado";
    return calcularDiasVencidos(cot.fechaVencimiento) > 0 ? "Vencido" : "Vigente";
}

function createdAtMs(c) {
    const t = c.createdAt;
    if (!t) return Date.now(); // escritura local pendiente: va de primera
    if (typeof t.toMillis === 'function') return t.toMillis();
    return new Date(t).getTime() || 0;
}

function procesarCotizacionDoc(docSnap) {
    const data = docSnap.data();
    
    let deudaUSD = Number(data.montoDeudaUSD) || 0;
    const deudaBs = Number(data.montoDeudaBs) || 0;
    const tasa = Number(data.tasaBCV) || 0;
    const monedaOrigen = data.monedaOrigen ||
        (deudaUSD === 0 && deudaBs > 0 ? 'Bs' : 'USD');
    
    // 🔥 SI NO HAY USD PERO SÍ BS, CALCULAMOS EL USD
    if (deudaUSD === 0 && deudaBs > 0) {
        // Usamos la tasa de la cotización, o 40 como respaldo si no hay
        const tasaCalculo = tasa > 0 ? tasa : 40; 
        deudaUSD = deudaBs / tasaCalculo;
        deudaUSD = round2(deudaUSD);
    }

    const pagado = Number(data.montoPagadoUSD) || 0;
    const saldo = data.pagadaManual ? 0 : Math.max(0, round2(deudaUSD - pagado));
    
    // Recalculamos el estatus con el USD real
    const cotTemp = { ...data, montoDeudaUSD: deudaUSD };
    const estatus = calcularEstatus(cotTemp);

    return {
        id: docSnap.id,
        ...data,
        montoDeudaUSD: deudaUSD, // Sobrescribimos con el valor calculado
        montoDeudaBs: deudaBs,
        monedaOrigen,
        pagadaManual: data.pagadaManual === true,
        observaciones: data.observaciones || '',
        tasaBCV: tasa,
        saldoPendiente: saldo,
        estatus,
        diasVencidos: estatus === "Vencido" ? calcularDiasVencidos(data.fechaVencimiento) : 0
    };
}

/**
 * Crea una cotización.
 * - fechaEmision: 'YYYY-MM-DD'
 * - mesCorte = mes en que se CARGA (no el de emisión)
 */
export async function crearCotizacion(data) {
    const numeroFactura = (data.numeroFactura || '').trim();
    const montoUSDIngresado = round2(data.montoDeudaUSD);
    const montoBsManual = Number(data.montoDeudaBs) || 0;
    const monedaOrigen = data.monedaOrigen === 'Bs' ? 'Bs' : 'USD';

    if (!numeroFactura || !data.clienteId || !data.fechaEmision ||
        (monedaOrigen === 'USD' ? !(montoUSDIngresado > 0) : !(montoBsManual > 0))) {
        throw new Error('Faltan datos obligatorios de la cotización');
    }

    if (await existeNumeroFacturaActivo(numeroFactura)) {
        throw new Error(`Ya existe una cotización con el número ${numeroFactura}`);
    }

    const tasa = await obtenerTasaBCV();
    if (monedaOrigen === 'Bs' && !(tasa > 0)) {
        throw new Error('No se pudo obtener la tasa BCV para convertir el monto en Bs');
    }
    const montoUSD = monedaOrigen === 'Bs'
        ? round2(montoBsManual / tasa)
        : montoUSDIngresado;
    const montoBs = montoBsManual > 0 ? round2(montoBsManual) : round2(montoUSD * tasa);

    const docRef = await addDoc(collection(db, COLLECTION_NAME), {
        numeroFactura,
        clienteId: data.clienteId,
        clienteNombre: data.clienteNombre,
        fechaEmision: data.fechaEmision,                                   // 'YYYY-MM-DD'
        diasCredito: DIAS_CREDITO,
        fechaVencimiento: sumarDias(data.fechaEmision, DIAS_CREDITO),      // 'YYYY-MM-DD'
        montoDeudaUSD: montoUSD,
        montoDeudaBs: montoBs,
        monedaOrigen,
        tasaBCV: tasa,
        montoPagadoUSD: 0,
        pagadaManual: false,
        observaciones: (data.observaciones || '').trim(),
        fechaCarga: getHoy(),
        mesCorte: getMesActual(),
        activo: true,
        createdAt: serverTimestamp()
    });

    return { id: docRef.id, success: true };
}

// Eliminación lógica (no se editan, solo se crean o eliminan)
export async function eliminarCotizacion(cotizacionId) {
    await updateDoc(doc(db, COLLECTION_NAME, cotizacionId), {
        activo: false,
        eliminadoAt: serverTimestamp()
    });
    return { success: true };
}

export async function restaurarCotizacion(cotizacionId) {
    const cotRef = doc(db, COLLECTION_NAME, cotizacionId);
    const eliminada = await getDoc(cotRef);
    if (!eliminada.exists() || eliminada.data().activo !== false) {
        throw new Error('La cotización eliminada no existe');
    }

    const numeroFactura = eliminada.data().numeroFactura;
    if (await existeNumeroFacturaActivo(numeroFactura)) {
        throw new Error(`Ya existe una cotización activa con el número ${numeroFactura}`);
    }

    await updateDoc(cotRef, {
        activo: true,
        restauradoAt: serverTimestamp()
    });
    return { success: true };
}

export async function obtenerCotizacionesEliminadas() {
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", false)
    ));
    const cotizaciones = snapshot.docs.map(procesarCotizacionDoc);
    cotizaciones.sort((a, b) => createdAtMs(b) - createdAtMs(a));
    return cotizaciones;
}

export async function actualizarPagoManual(cotizacionId, pagada) {
    const cotRef = doc(db, COLLECTION_NAME, cotizacionId);
    await updateDoc(cotRef, {
        pagadaManual: Boolean(pagada),
        updatedAt: serverTimestamp()
    });
    return { success: true };
}

export function escucharCotizaciones(mes, callback) {
    // En lugar de filtrar en Firestore (que fallará con los datos viejos),
    // traemos todas y filtramos en JS.
    const q = query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    );

    return onSnapshot(q, (snapshot) => {
        let cotizaciones = snapshot.docs.map(procesarCotizacionDoc);
        
        // Filtro inteligente: acepta mesCorte "2025-04", "ABRIL 2025", "ABRIL", etc.
        if (mes) {
            const [year, month] = mes.split('-'); // "2025", "04"
            const mesesTexto = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
            const nombreMes = mesesTexto[parseInt(month) - 1]; // "ABRIL"

            cotizaciones = cotizaciones.filter(c => {
                const mc = String(c.mesCorte || '').toUpperCase();
                // Si el mesCorte es "2025-04" (formato nuevo)
                if (mc === mes) return true;
                // Si el mesCorte es "ABRIL" (formato viejo Excel)
                if (mc === nombreMes) return true;
                // Si es "ABRIL 2025"
                if (mc.includes(nombreMes) && mc.includes(year)) return true;
                // Si no tiene mesCorte, lo mostramos en el mes actual basándonos en createdAt
                if (!mc && c.createdAt) {
                    const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
                    return d.getFullYear() === parseInt(year) && (d.getMonth() + 1) === parseInt(month);
                }
                return false;
            });
        }

        cotizaciones.sort((a, b) => createdAtMs(b) - createdAtMs(a));
        callback(cotizaciones);
    }, (error) => {
        console.error("Error al escuchar cotizaciones:", error);
    });
}

export async function obtenerCotizacionesPorMes(mes) {
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    ));
    const lista = filtrarCotizacionesPorMes(snapshot.docs.map(procesarCotizacionDoc), mes);
    lista.sort((a, b) => createdAtMs(a) - createdAtMs(b));
    return lista;
}

export function filtrarCotizacionesPorMes(cotizaciones, mes) {
    if (!mes) return cotizaciones;
    const [year, month] = mes.split('-');
    const mesesTexto = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
    const nombreMes = mesesTexto[parseInt(month, 10) - 1];

    return cotizaciones.filter(c => {
        const mc = String(c.mesCorte || '').toUpperCase();
        if (mc === mes) return true;
        if (mc === nombreMes) {
            if (!c.createdAt) return true;
            const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
            return d.getFullYear() === Number(year) && d.getMonth() + 1 === Number(month);
        }
        if (mc.includes(nombreMes) && mc.includes(year)) return true;
        if (!mc && c.createdAt) {
            const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
            return d.getFullYear() === Number(year) && d.getMonth() + 1 === Number(month);
        }
        return false;
    });
}

export async function obtenerCotizacionesActivas() {
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    ));
    const lista = snapshot.docs.map(procesarCotizacionDoc);
    lista.sort((a, b) => createdAtMs(a) - createdAtMs(b));
    return lista;
}

export async function obtenerCotizacionesPorCliente(clienteId) {
    try {
        const snapshot = await getDocs(query(
            collection(db, COLLECTION_NAME),
            where("activo", "==", true),
            where("clienteId", "==", clienteId)
        ));
        const lista = snapshot.docs.map(procesarCotizacionDoc);
        lista.sort((a, b) => createdAtMs(a) - createdAtMs(b));
        return lista;
    } catch (error) {
        console.error("Error al obtener cotizaciones por cliente:", error);
        return [];
    }
}