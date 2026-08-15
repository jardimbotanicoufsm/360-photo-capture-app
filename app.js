// State
const TOTAL_LEVELS = 5;
const SHOTS_PER_LEVEL = 8;
const TOTAL_SHOTS = TOTAL_LEVELS * SHOTS_PER_LEVEL;

// Use targets in degrees (Pitch). 
// 0 is horizon, positive is looking up, negative is looking down.
const LEVEL_PITCH_TARGETS = [60, 30, 0, -30, -60];
const LEVEL_NAMES = ["Top (+60°)", "Upper Mid (+30°)", "Horizon (0°)", "Lower Mid (-30°)", "Bottom (-60°)"];

let currentLevel = 0; // 0 to 4
let currentShot = 0; // 0 to 7
let capturedImages = []; // Array of Blobs

// Elements
const introScreen = document.getElementById('intro-screen');
const captureScreen = document.getElementById('capture-screen');
const startBtn = document.getElementById('start-btn');
const errorMsg = document.getElementById('permission-error');
const captureBtn = document.getElementById('capture-btn');
const exportBtn = document.getElementById('export-btn');
const video = document.getElementById('camera-feed');
const onionSkin = document.getElementById('onion-skin');
const flash = document.getElementById('flash-effect');

// HUD Elements
const levelText = document.getElementById('level-text');
const shotText = document.getElementById('shot-text');
const promptText = document.getElementById('instruction-prompt');
const progressFill = document.getElementById('global-progress-fill');
const gyroBall = document.getElementById('gyro-ball');
const gyroText = document.getElementById('gyro-text');

let isGyroSupported = false;
let currentPitch = null;

// Start & Request Permissions
startBtn.addEventListener('click', async () => {
    try {
        errorMsg.classList.add('hidden');
        
        // 1. Request Camera Access
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: 'environment', // Rear camera explicitly
                width: { ideal: 4096 }, // Try for high resolution
                height: { ideal: 2160 }
            },
            audio: false
        });
        
        video.srcObject = stream;
        
        // 2. Request Gyroscope Permission (required on iOS)
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            const permissionState = await DeviceOrientationEvent.requestPermission();
            if (permissionState === 'granted') {
                window.addEventListener('deviceorientation', handleOrientation);
                isGyroSupported = true;
            } else {
                throw new Error("Gyroscope permission denied.");
            }
        } else {
            // Non-iOS / Android (permission implicitly granted)
            window.addEventListener('deviceorientation', handleOrientation);
            isGyroSupported = true;
        }

        // Wait for video to be ready before showing
        video.onloadedmetadata = () => {
            // Match canvas size to video internal resolution
            onionSkin.width = video.videoWidth;
            onionSkin.height = video.videoHeight;
            
            // Switch screens
            introScreen.classList.remove('active');
            introScreen.classList.add('hidden');
            captureScreen.classList.remove('hidden');
            captureScreen.classList.add('active');
            
            updateUI();
        };

    } catch (err) {
        console.error("Initialization error:", err);
        errorMsg.innerText = "Error: " + err.message + ". Please ensure camera permissions are allowed.";
        errorMsg.classList.remove('hidden');
    }
});

// Calculate pitch (0 = horizon, +90 = straight up, -90 = straight down)
function handleOrientation(event) {
    if (!event.beta) return;
    
    // Simplification for portrait mode predominantly:
    // When phone is perfectly vertical, beta = 90
    // So Pitch = 90 - beta
    let pitch = 90 - event.beta;
    
    // Quick safeguard if user is using it in landscape:
    let angle = screen.orientation ? screen.orientation.angle : window.orientation || 0;
    if (angle === 90 || angle === -90) {
        // Landscape mode: gamma is the main tilt axis.
        // gamma is -90 to 90. If vertical, gamma could be roughly -90 or 90.
        // For simplicity, we assume portrait tripod mounting for 360 generally.
        pitch = Math.abs(event.gamma) - 90; // rough approximation
    }
    
    currentPitch = pitch;
    updateGyroUI();
}

function updateGyroUI() {
    if (currentPitch === null) return;
    
    const targetPitch = LEVEL_PITCH_TARGETS[currentLevel];
    gyroText.innerText = `Tilt: ${Math.round(currentPitch)}°`;
    
    // Track limits internally (-90 to 90 degree) mapped to CSS top %
    // We want the ball to move along a track height.
    // Let's visualize range of [Target + 45°, Target - 45°]
    let diff = currentPitch - targetPitch;
    
    // Clamp difference to visual range (-45 to 45)
    diff = Math.max(-45, Math.min(45, diff));
    
    // Map to percentage (Top = 0%, Bottom = 100%)
    // Positive diff (looking too high) -> move ball up (lower % top)
    // Negative diff (looking too low) -> move ball down (higher % top)
    let percentage = 50 - (diff / 45) * 50;
    gyroBall.style.top = `${percentage}%`;
    
    // If within margin of error (±5 degrees), turn it green
    if (Math.abs(diff) <= 5) {
        gyroBall.classList.add('aligned');
    } else {
        gyroBall.classList.remove('aligned');
    }
}

function updateUI() {
    const totalDone = (currentLevel * SHOTS_PER_LEVEL) + currentShot;
    const progressPercent = (totalDone / TOTAL_SHOTS) * 100;
    progressFill.style.width = `${progressPercent}%`;

    if (totalDone >= TOTAL_SHOTS) {
        // Finished everything
        levelText.innerText = "Complete";
        shotText.innerText = "";
        promptText.innerText = "All shots complete! You can now export.";
        captureBtn.classList.add('hidden');
        exportBtn.classList.remove('hidden');
        return;
    }

    levelText.innerText = `Level ${currentLevel + 1}/5 - Target: ${LEVEL_NAMES[currentLevel]}`;
    shotText.innerText = `Shot ${currentShot + 1} of 8`;
    
    if (currentShot === 0) {
        promptText.innerText = `Position camera for ${LEVEL_NAMES[currentLevel]}.`;
        if (currentLevel > 0) promptText.innerText += " Clear onion skin, start fresh angle.";
    } else {
        promptText.innerText = `Rotate right ~45°. Match overlapping ghost image.`;
    }
}

// Draw current video frame to an invisible, full resolution canvas to grab the blob
function captureFullResFrame() {
    return new Promise((resolve) => {
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = video.videoWidth;
        tempCanvas.height = video.videoHeight;
        const ctx = tempCanvas.getContext('2d');
        ctx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);
        
        // Use JPEG for export compression
        tempCanvas.toBlob((blob) => {
            resolve(blob);
        }, 'image/jpeg', 0.92);
    });
}

// Draw the frame onto the overlay canvas for the "onion skin" effect
function updateOnionSkin(videoElement) {
    const ctx = onionSkin.getContext('2d');
    ctx.clearRect(0, 0, onionSkin.width, onionSkin.height);
    // Draw current feed to overlay (it has 0.4 opacity in CSS)
    ctx.drawImage(videoElement, 0, 0, onionSkin.width, onionSkin.height);
}

captureBtn.addEventListener('click', async () => {
    if (currentLevel >= TOTAL_LEVELS) return;

    // 1. Flash effect
    flash.classList.add('animate');
    setTimeout(() => {
        flash.classList.remove('animate');
    }, 100);

    // 2. Capture
    const blob = await captureFullResFrame();
    
    // Store image info
    capturedImages.push({
        level: currentLevel,
        shot: currentShot,
        blob: blob
    });

    // 3. Update overlay for the *next* shot (only if it's the same level)
    if (currentShot < SHOTS_PER_LEVEL - 1) {
        updateOnionSkin(video);
    } else {
        // Moving to next level, clear onion skin so user starts clean.
        const ctx = onionSkin.getContext('2d');
        ctx.clearRect(0, 0, onionSkin.width, onionSkin.height);
    }

    // 4. Update State
    currentShot++;
    if (currentShot >= SHOTS_PER_LEVEL) {
        currentShot = 0;
        currentLevel++;
    }

    updateUI();
});

exportBtn.addEventListener('click', async () => {
    exportBtn.innerText = "Preparing ZIP...";
    exportBtn.disabled = true;

    try {
        const zip = new JSZip();
        const folder = zip.folder("360_photos");

        // Add all blobs
        capturedImages.forEach(img => {
            // zero-padded numbers for clean sorting (e.g. L01_S03.jpg)
            const l = String(img.level + 1).padStart(2, '0');
            const s = String(img.shot + 1).padStart(2, '0');
            const filename = `level_${l}_shot_${s}.jpg`;
            folder.file(filename, img.blob);
        });

        // Generate zip
        const zipContent = await zip.generateAsync({ type: "blob" });
        
        // Trigger download
        const url = URL.createObjectURL(zipContent);
        const a = document.createElement("a");
        a.style.display = "none";
        a.href = url;
        a.download = "360_panorama_photos.zip";
        document.body.appendChild(a);
        a.click();
        
        // Cleanup
        setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
        }, 1000);

        exportBtn.innerText = "Downloaded!";
        exportBtn.style.background = "var(--success)";
    } catch (e) {
        console.error("ZIP Generation error", e);
        alert("Failed to create ZIP file. Ensure you have enough memory.");
        exportBtn.innerText = "Export to ZIP";
        exportBtn.disabled = false;
    }
});
