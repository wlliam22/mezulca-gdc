import { auth } from '../config/firebase-config.js';
import { db } from '../config/firebase-config.js';
import {
    collection,
    doc,
    getDocs,
    limit,
    orderBy,
    query,
    serverTimestamp
} from 'firebase/firestore';

function eventoAuditoria(evento) {
    return {
        ...evento,
        usuario: auth.currentUser?.email || 'desconocido',
        creadoAt: serverTimestamp()
    };
}

export function registrarAuditoriaEnBatch(batch, evento) {
    const ref = doc(collection(db, 'auditoria'));
    batch.set(ref, eventoAuditoria(evento));
}

export function registrarAuditoriaEnTransaccion(transaction, evento) {
    const ref = doc(collection(db, 'auditoria'));
    transaction.set(ref, eventoAuditoria(evento));
}

export async function obtenerHistorialAuditoria(maximo = 200) {
    const snapshot = await getDocs(query(
        collection(db, 'auditoria'),
        orderBy('creadoAt', 'desc'),
        limit(maximo)
    ));

    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
}
