import { useEffect, useRef, useState } from 'react';

// Keep the WASM version aligned with the JS dependency.
const wasmRoot = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const modelPath = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function cameraError(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Allow camera access in your browser and try again.';
  if (error.name === 'NotFoundError') return 'No camera was found.';
  return 'The camera is unavailable. Check that it is connected and try again.';
}

export default function HandDemonstration({ toolId, active, onSelect, inputRef, guide = true, onGuide }) {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState('Starting camera…');
  const [detected, setDetected] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const sampleRef = useRef(null);
  const startRef = useRef(null);
  // True between the artist pressing Record and Stop; the take's 'start' is sent with the first hand sample after Record.
  const armedRef = useRef(false);
  const cameraOn = active && enabled;

  useEffect(() => {
    if (active) return;
    setEnabled(false);
    setDetected(false);
    setRecording(false);
    setRecorded(false);
  }, [active]);

  function send(phase, sample, startTime) {
    inputRef.current?.({
      toolId, phase, elapsedMs: sample.time - startTime,
      x: sample.landmarks[8].x, y: sample.landmarks[8].y,
      landmarks: sample.landmarks,
      hands: sample.hands,
    });
  }

  function finishRecording() {
    const wasArmed = armedRef.current;
    armedRef.current = false;
    setRecording(false);
    if (startRef.current === null) return;
    if (sampleRef.current) send('end', sampleRef.current, startRef.current);
    startRef.current = null;
    if (wasArmed) setRecorded(true);
  }

  function startRecording() {
    armedRef.current = true;
    startRef.current = null;
    setRecording(true);
    setRecorded(false);
  }

  useEffect(() => {
    if (!cameraOn) return;
    const video = videoRef.current;
    const overlay = overlayRef.current;
    const context = overlay.getContext('2d');
    let disposed = false;
    let stream;
    let tracker;
    let frame;
    let wasDetected = false;
    let lastVideoTime = -1;
    let lastSampleTime = -Infinity;

    function fail(message) {
      if (disposed) return;
      finishRecording();
      setDetected(false);
      setError(message);
      setEnabled(false);
    }

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          fail('A camera requires HTTPS or localhost.');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.getVideoTracks()[0]?.addEventListener('ended', () => fail('The camera disconnected.'));
        video.srcObject = stream;
        await video.play();
      } catch (error) {
        fail(cameraError(error));
        return;
      }

      if (disposed) return;
      setStatus('Loading hand tracking…');
      try {
        const { FilesetResolver, HandLandmarker, DrawingUtils } = await import('@mediapipe/tasks-vision');
        if (disposed) return;
        const vision = await FilesetResolver.forVisionTasks(wasmRoot);
        if (disposed) return;
        tracker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelPath },
          runningMode: 'VIDEO',
          numHands: 2,
        });
        if (disposed) {
          tracker.close();
          return;
        }
        const drawing = new DrawingUtils(context);
        setStatus('Show one or both hands');

        function trackHand(time) {
          if (disposed) return;
          if (video.readyState >= 2 && video.currentTime !== lastVideoTime && time - lastSampleTime >= 40) {
            lastVideoTime = video.currentTime;
            lastSampleTime = time;
            let found;
            try {
              found = tracker.detectForVideo(video, time).landmarks;
            } catch (error) {
              console.error('Hand tracking failed', error);
              fail('Hand tracking stopped. Turn the camera on to retry.');
              return;
            }
            if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
              overlay.width = video.videoWidth;
              overlay.height = video.videoHeight;
            }
            context.clearRect(0, 0, overlay.width, overlay.height);
            const hand = found?.length > 0;
            if (hand) {
              for (const points of found) {
                drawing.drawConnectors(points, HandLandmarker.HAND_CONNECTIONS, { color: '#67f3cc', lineWidth: 2 });
                drawing.drawLandmarks(points, { color: '#fff', fillColor: '#0d8368', radius: 3 });
              }
              // Mirrored to match the preview; hands ordered left to right by the wrist, so an index stays with the same hand.
              const hands = found
                .map((points) => points.map(({ x, y, z }) => ({ x: 1 - x, y, z })))
                .sort((a, b) => a[0].x - b[0].x);
              sampleRef.current = { time, landmarks: hands[0], hands };
              // The artist starts and stops a take; a hand leaving the view only pauses its samples.
              if (armedRef.current) {
                if (startRef.current === null) {
                  startRef.current = time;
                  send('start', sampleRef.current, time);
                } else send('move', sampleRef.current, startRef.current);
              }
            }
            if (Boolean(hand) !== wasDetected) {
              wasDetected = Boolean(hand);
              setDetected(wasDetected);
              setStatus(wasDetected ? 'Hand detected' : 'Hand out of view');
            }
          }
          frame = requestAnimationFrame(trackHand);
        }

        frame = requestAnimationFrame(trackHand);
      } catch (error) {
        console.error('Could not load hand tracking', error);
        fail('Hand tracking could not load. Check your connection and try again.');
      }
    }

    startCamera();
    return () => {
      disposed = true;
      // Turning the camera off keeps the take: it ends as if the hand had left.
      if (startRef.current !== null && sampleRef.current) send('end', sampleRef.current, startRef.current);
      startRef.current = null;
      armedRef.current = false;
      sampleRef.current = null;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      tracker?.close();
    };
  }, [cameraOn, toolId, inputRef]);

  return (
    <section className="lens-hand" aria-label="Hand demonstration">
      <div className="lens-hand-head">
        <strong title="Hand demonstration">Hand</strong>
        <button
          className={`small${guide && active ? ' on' : ''}`}
          aria-pressed={guide && active}
          title="Show in the artwork how to move the hand and which hand value drives which artwork value"
          onClick={() => {
            // The lens draws the guide only for the active tool, so showing it selects this tool.
            if (!active) {
              onSelect();
              onGuide?.(true);
            } else onGuide?.(!guide);
          }}
        >
          Guide
        </button>
        <button
          className={`small lens-hand-record${recording ? ' recording' : ''}`}
          aria-pressed={recording}
          title={recording ? 'Stop the take and turn the camera off' : 'Turn the camera on and record a take'}
          onClick={() => {
            if (recording) {
              finishRecording();
              setDetected(false);
              setEnabled(false);
            } else {
              setError('');
              setStatus('Starting camera…');
              onSelect();
              setEnabled(true);
              startRecording();
            }
          }}
        >
          {recording ? '■ Stop' : '● Record'}
        </button>
      </div>
      {cameraOn && (
        <div className="lens-hand-body">
          <div className="lens-hand-preview">
            <video ref={videoRef} muted playsInline aria-hidden="true" />
            <canvas ref={overlayRef} role="img" aria-label="Tracked hand pose" />
          </div>
          <div className="lens-hand-controls">
            <span className={detected ? 'lens-hand-detected' : 'muted'} role="status">
              {/^(Starting|Loading)/.test(status) ? status : detected ? 'Recording' : 'Recording · show your hand'}
            </span>
          </div>
        </div>
      )}
      {!cameraOn && recorded && !error && <span className="muted">Take captured · playing in a loop</span>}
      {error && <span className="lens-hand-error" role="alert">{error}</span>}
    </section>
  );
}
