import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';

export function useNetworkStatus() {
    const [isOnline, setIsOnline] = useState(true);

    useEffect(() => {
        const checkNetwork = async () => {
            try {
                const available = await invoke<boolean>('cmd_is_network_available');
                setIsOnline(available);
            } catch {
                setIsOnline(navigator.onLine);
            }
        };

        checkNetwork();
        const interval = setInterval(checkNetwork, 15000);
        return () => clearInterval(interval);
    }, []);

    return isOnline;
}
