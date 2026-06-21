console.log('🚀 Background service worker started!');

chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    console.log('📨 Background received:', request.action);

    if (request.action === 'captureVisibleTab') {
        captureWithRetry(sendResponse, 0);
        return true;
    }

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
});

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