import { useState, useEffect, useCallback } from 'react';
import { registerFile } from '../lib/tauri/file-registry';

interface UseFileDropOptions {
  onFilesDropped?: (paths: string[]) => void;
}

export function useFileDrop(options?: UseFileDropOptions) {
  const [isDragging, setIsDragging] = useState(false);

  const onFilesDropped = options?.onFilesDropped;

  const handleDrop = useCallback((paths: string[]) => {
    onFilesDropped?.(paths);
  }, [onFilesDropped]);

  useEffect(() => {
    let dragCounter = 0;

    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragCounter++;
        setIsDragging(true);
      }
    };
    const onDragLeave = (_e: DragEvent) => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setIsDragging(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsDragging(false);
      if (!e.dataTransfer?.files?.length) return;
      const paths: string[] = [];
      Array.from(e.dataTransfer.files).forEach((file, i) => {
        const key = `__webfile__${Date.now()}_${i}_${file.name}`;
        registerFile(key, file);
        paths.push(key);
      });
      handleDrop(paths);
    };

    document.addEventListener('dragenter', onDragEnter);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragenter', onDragEnter);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }, [handleDrop]);

  return { isDragging };
}
