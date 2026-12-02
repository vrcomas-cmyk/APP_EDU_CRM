import { useEffect, useState } from 'react';

/** Cambia cada vez que el catálogo se descarga o cambia de estado: úsalo como dependencia de `useMemo`. */
export function useVersionCatalogo(): number {
    const [version, setVersion] = useState(0);
    useEffect(() => {
        const subir = () => setVersion(n => n + 1);
        window.addEventListener('pdt:catalogo-actualizado', subir);
        window.addEventListener('pdt:catalogo-estado', subir);
        return () => {
            window.removeEventListener('pdt:catalogo-actualizado', subir);
            window.removeEventListener('pdt:catalogo-estado', subir);
        };
    }, []);
    return version;
}
