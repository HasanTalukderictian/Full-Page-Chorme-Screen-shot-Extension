console.log('📹 Offscreen document loaded');

let mediaRecorder = null;
let recordedChunks = [];
let mediaStream = null;

// ============================================
// MESSAGE HANDLERS
// ============================================

chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
    console.log('📨 Offscreen received:', message.type);

    if (message.type === 'start-recording') {
        startRecording(message.data);
        sendResponse({ success: true });
        return true;
    }

    if (message.type === 'stop-recording') {
        stopRecording();
        sendResponse({ success: true });
        return true;
    }
});

// ============================================
// RECORDING FUNCTIONS
// ============================================

async function startRecording(streamId) {
    try {
        console.log('🎥 Starting recording with stream ID:', streamId);

        // Get media stream using the stream ID
        mediaStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                mandatory: {
                    chromeMediaSource: 'tab',
                    chromeMediaSourceId: streamId
                }
            },
            video: {
                mandatory: {
                    chromeMediaSource: 'tab',
                    chromeMediaSourceId: streamId,
                    minFrameRate: 30,
                    maxFrameRate: 60
                }
            }
        });

        console.log('✅ Media stream obtained');

        // Create media recorder
        mediaRecorder = new MediaRecorder(mediaStream, {
            mimeType: 'video/webm;codecs=vp9,opus',
            videoBitsPerSecond: 2500000,
            audioBitsPerSecond: 128000
        });

        recordedChunks = [];

        mediaRecorder.ondataavailable = function(event) {
            if (event.data && event.data.size > 0) {
                recordedChunks.push(event.data);
                console.log('📦 Chunk received, size:', event.data.size);
            }
        };

        mediaRecorder.onstop = function() {
            console.log('⏹️ Recording stopped, chunks:', recordedChunks.length);

            if (recordedChunks.length === 0) {
                console.log('⚠️ No data recorded');
                return;
            }

            // Create blob from recorded chunks
            var blob = new Blob(recordedChunks, {
                type: 'video/webm'
            });

            console.log('📊 Recording size:', blob.size);

            // Create URL for download
            var url = URL.createObjectURL(blob);

            // Send to background for download
            chrome.runtime.sendMessage({
                type: 'download-recording',
                data: url
            }, function(response) {
                console.log('📨 Download response:', response);
            });

            // Clean up
            if (mediaStream) {
                mediaStream.getTracks().forEach(function(track) {
                    track.stop();
                });
                mediaStream = null;
            }
        };

        // Start recording with 1-second chunks for smoother saving
        mediaRecorder.start(1000);
        console.log('✅ Recording started');

    } catch (error) {
        console.error('❌ Recording error:', error);
        // Notify about error
        chrome.runtime.sendMessage({
            type: 'recording-error',
            error: error.message
        });
    }
}

function stopRecording() {
    try {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
            console.log('⏹️ MediaRecorder stopped');
        } else {
            console.log('⚠️ No active recording to stop');
            if (mediaStream) {
                mediaStream.getTracks().forEach(function(track) {
                    track.stop();
                });
                mediaStream = null;
            }
        }
    } catch (error) {
        console.error('❌ Stop error:', error);
    }
}

// Handle page unload
window.addEventListener('beforeunload', function() {
    if (mediaStream) {
        mediaStream.getTracks().forEach(function(track) {
            track.stop();
        });
        mediaStream = null;
    }
});

console.log('✅ Offscreen document ready!');