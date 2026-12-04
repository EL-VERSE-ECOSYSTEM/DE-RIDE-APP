'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, CircleStop, RefreshCw } from 'lucide-react';

/** Browser-only live selfie capture. No image leaves the device until the caller uploads it. */
export function LiveSelfieCapture({ file, onCapture }: { file: File | null; onCapture: (file: File | null) => void }) {
  const [cameraOn, setCameraOn] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  useEffect(() => () => { streamRef.current?.getTracks().forEach((track) => track.stop()); }, []);

  async function startCamera() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser does not expose a camera. Upload a clear face photo instead.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
      streamRef.current = stream;
      setCameraOn(true);
      window.setTimeout(() => {
        if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play(); }
      }, 0);
    } catch {
      setError('Camera access was blocked. Allow camera permission in your browser settings, or upload a face photo instead.');
    }
  }

  function capture() {
    const video = videoRef.current;
    if (!video?.videoWidth) { setError('The camera is still starting. Try capture again in a moment.'); return; }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) { setError('The selfie could not be captured. Try again.'); return; }
      onCapture(new File([blob], 'deride-selfie.jpg', { type: 'image/jpeg' }));
      stopCamera();
    }, 'image/jpeg', .85);
  }

  return (
    <div className="selfie-capture">
      {cameraOn ? <video ref={videoRef} playsInline muted autoPlay aria-label="Live selfie camera preview" /> : file ? (
        <div className="selfie-preview"><Camera size={22} /><strong>Selfie captured</strong><small>{file.name}</small></div>
      ) : <div className="selfie-preview"><Camera size={22} /><strong>No selfie yet</strong><small>Open the camera to capture a clear face photo.</small></div>}
      <div className="selfie-actions">
        {cameraOn ? (
          <>
            <button type="button" className="button-primary" onClick={capture}><CircleStop size={15} /> Capture selfie</button>
            <button type="button" className="button-secondary" onClick={stopCamera}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" className="button-secondary" onClick={() => void startCamera()}><Camera size={15} /> {file ? 'Retake selfie' : 'Open live camera'}</button>
            {file && <button type="button" className="retry-button" onClick={() => onCapture(null)}><RefreshCw size={13} /> Clear</button>}
          </>
        )}
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
  );
}
