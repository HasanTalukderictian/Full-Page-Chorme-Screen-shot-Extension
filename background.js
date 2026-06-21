console.log('🚀 Background service worker started!');

var isRecording = false;
var offscreenDocument = null;
var recordingDataUrl = null;

// ============================================
// RECORDING FUNCTIONS
// ============================================

async function startRecording(tabId) {
    try {
        console.log('🎥 Creating offscreen document...');

        // Create offscreen document
        await chrome.offscreen.createDocument({
            url: 'offscreen.html',
            reasons: ['USER_MEDIA'],
            justification: 'Recording tab content'
        });

        console.log('✅ Offscreen document created');

        // Get stream ID for the tab
        const streamId = await chrome.tabCapture.getMediaStreamId({
            targetTabId: tabId
        });

        console.log('📡 Stream ID obtained:', streamId);

        // Send to offscreen document
        chrome.runtime.sendMessage({
            type: 'start-recording',
            data: streamId
        });

        isRecording = true;
        return { success: true, message: 'Recording started' };
    } catch (error) {
        console.error('❌ Recording error:', error);
        return { success: false, error: error.message };
    }
}

function stopRecording() {
    try {
        console.log('⏹️ Stopping recording...');

        // Send stop message to offscreen document
        chrome.runtime.sendMessage({
            type: 'stop-recording'
        });

        // Close offscreen document after a delay
        setTimeout(function() {
            chrome.offscreen.closeDocument();
            console.log('✅ Offscreen document closed');
        }, 1000);

        isRecording = false;
        return { success: true, message: 'Recording stopped' };
    } catch (error) {
        console.error('❌ Stop error:', error);
        return { success: false, error: error.message };
    }
}

// ============================================
// MESSAGE HANDLERS
// ============================================

chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    console.log('📨 Background received:', request.action || request.type);

    // Screenshot capture
    if (request.action === 'captureVisibleTab') {
        captureWithRetry(sendResponse, 0);
        return true;
    }

    // Download file
    if (request.action === 'downloadFile') {
        chrome.downloads.download({
            url: request.url,
            filename: request.filename,
            saveAs: true
        }, function(downloadId) {
            if (chrome.runtime.lastError) {
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else {
                sendResponse({ success: true, downloadId: downloadId });
            }
        });
        return true;
    }

    // Start recording
    if (request.action === 'startRecording') {
        startRecording(request.tabId).then(function(result) {
            sendResponse(result);
        }).catch(function(error) {
            sendResponse({ success: false, error: error.message });
        });
        return true;
    }

    // Stop recording
    if (request.action === 'stopRecording') {
        var result = stopRecording();
        sendResponse(result);
        return true;
    }

    // Get recording status
    if (request.action === 'getRecordingStatus') {
        sendResponse({ isRecording: isRecording });
        return true;
    }

    // From offscreen: download recording
    if (request.type === 'download-recording') {
        console.log('💾 Downloading recording...');
        chrome.downloads.download({
            url: request.data,
            filename: 'recording-' + Date.now() + '.webm',
            saveAs: true
        }, function(downloadId) {
            if (chrome.runtime.lastError) {
                console.error('❌ Download error:', chrome.runtime.lastError);
            } else {
                console.log('✅ Download started:', downloadId);
            }
        });
        sendResponse({ success: true });
        return true;
    }
});

// ============================================
// CAPTURE WITH RETRY
// ============================================

function captureWithRetry(sendResponse, retryCount) {
    chrome.tabs.captureVisibleTab(null, { format: 'png' }, function(dataUrl) {
        if (chrome.runtime.lastError) {
            var errorMsg = chrome.runtime.lastError.message;
            console.log('❌ Capture error:', errorMsg);

            if (errorMsg.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND') && retryCount < 3) {
                console.log('⏳ Retrying in 1 second... (attempt', retryCount + 1, ')');
                setTimeout(function() {
                    captureWithRetry(sendResponse, retryCount + 1);
                }, 1000);
                return;
            }

            sendResponse({ success: false, error: errorMsg });
        } else {
            console.log('✅ Capture successful');
            sendResponse({ success: true, dataUrl: dataUrl });
        }
    });
}

console.log('✅ Background ready!');