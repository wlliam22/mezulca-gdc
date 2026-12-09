import { db } from '../config/firebase-config.js';
import { 
    collection,
    doc,
    getDocs,
    runTransaction,
    serverTimestamp,
    writeBatch
} from 'firebase/firestore';
import {
    registrarAuditoriaEnBatch,
    registrarAuditoriaEnTransaccion
} from './audit.service.js';

const COLLECTION_NAME = "clientes";

export async function crearCliente(clienteData) {
    try {
        const docRef = doc(collection(db, COLLECTION_NAME));
        const cliente = {
            nombreEmpresa: clienteData.nombreEmpresa.trim(),
            telefono: clienteData.telefono?.trim() || '',
            direccion: clienteData.direccion?.trim() || '',
            activo: true,
            createdAt: serverTimestamp()
        };
        const batch = writeBatch(db);
        batch.set(docRef, cliente);
        registrarAuditoriaEnBatch(batch, {
            accion: 'crear',
            entidad: 'cliente',
            entidadId: docRef.id,
            descripcion: `Creó el cliente ${cliente.nombreEmpresa}`
        });
        await batch.commit();
        return { id: docRef.id, success: true };
    } catch (error) {
        console.error("Error al crear cliente:", error);
        throw error;
    }
}

export async function actualizarCliente(clienteId, clienteData) {
    const clienteRef = doc(db, COLLECTION_NAME, clienteId);

    await runTransaction(db, async transaction => {
        const clienteSnap = await transaction.get(clienteRef);
        if (!clienteSnap.exists() || clienteSnap.data().activo === false) {
            throw new Error('El cliente no existe o está desactivado');
        }

        const anterior = clienteSnap.data();
        const actualizado = {
            nombreEmpresa: clienteData.nombreEmpresa.trim(),
            telefono: clienteData.telefono?.trim() || '',
            direccion: clienteData.direccion?.trim() || '',
            updatedAt: serverTimestamp()
        };
        transaction.update(clienteRef, actualizado);
        registrarAuditoriaEnTransaccion(transaction, {
            accion: 'editar',
            entidad: 'cliente',
            entidadId: clienteId,
            descripcion: `Editó el cliente ${actualizado.nombreEmpresa}`,
            cambios: {
                anterior: {
                    nombreEmpresa: anterior.nombreEmpresa || '',
                    telefono: anterior.telefono || '',
                    direccion: anterior.direccion || ''
                },
                nuevo: {
                    nombreEmpresa: actualizado.nombreEmpresa,
                    telefono: actualizado.telefono,
                    direccion: actualizado.direccion
                }
            }
        });
    });

    return { success: true };
}

export async function obtenerClientes() {
    try {
        // Consulta limpia a la colección sin restricciones de índice
        const snapshot = await getDocs(collection(db, COLLECTION_NAME));
        
        const clientes = snapshot.docs
            .map(docSnap => ({
                id: docSnap.id,
                ...docSnap.data()
            }))
            // Mantiene los activos y los que no tenían la propiedad 'activo' definida
            .filter(cliente => cliente.activo !== false);

        // Ordenamiento seguro
        clientes.sort((a, b) => {
            const nombreA = a.nombreEmpresa || '';
            const nombreB = b.nombreEmpresa || '';
            return nombreA.localeCompare(nombreB);
        });

        console.log("Clientes cargados desde Firestore:", clientes);
        return clientes;
    } catch (error) {
        console.error("Error al obtener clientes:", error);
        return [];
    }
}

// Soft Delete (Borrado Lógico)
export async function desactivarCliente(clienteId) {
    try {
        const clienteRef = doc(db, COLLECTION_NAME, clienteId);
        await runTransaction(db, async transaction => {
            const clienteSnap = await transaction.get(clienteRef);
            if (!clienteSnap.exists() || clienteSnap.data().activo === false) {
                throw new Error('El cliente no existe o ya está desactivado');
            }
            transaction.update(clienteRef, {
                activo: false,
                desactivadoAt: serverTimestamp()
            });
            registrarAuditoriaEnTransaccion(transaction, {
                accion: 'desactivar',
                entidad: 'cliente',
                entidadId: clienteId,
                descripcion: `Desactivó el cliente ${clienteSnap.data().nombreEmpresa || ''}`
            });
        });
        return { success: true };
    } catch (error) {
        console.error("Error al desactivar cliente:", error);
        throw error;
    }
}