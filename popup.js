document.addEventListener('DOMContentLoaded', function() {
    console.log('🟢 Popup loaded!');

    var statusDiv = document.getElementById('status');

    function showStatus(message, type) {
        if (statusDiv) {
            statusDiv.textContent = message;
            statusDiv.className = 'status show';
            if (type === 'success') {
                statusDiv.className = 'status show success';
            } else if (type === 'error') {
                statusDiv.className = 'status show error';
            }
            if (type !== 'error') {
                setTimeout(function() {
                    statusDiv.className = 'status';
                }, 5000);
            }
        }
        console.log('📢 Status:', message);
    }

    function captureFullPage(format) {
        console.log('🎯 Capturing:', format);
        showStatus('⏳ Capturing full page...', '');

        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (!tabs || tabs.length === 0) {
                showStatus('❌ No active tab found', 'error');
                return;
            }

            var tab = tabs[0];
            console.log('🎯 Tab:', tab.id);

            if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://')) {
                showStatus('❌ Cannot capture Chrome pages', 'error');
                return;
            }

            chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content.js']
            }, function() {
                if (chrome.runtime.lastError) {
                    console.error('❌ Injection error:', chrome.runtime.lastError);
                    showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                    return;
                }

                console.log('✅ Content script injected');

                chrome.tabs.sendMessage(tab.id, {
                    action: 'captureFullPage',
                    format: format
                }, function(response) {
                    if (chrome.runtime.lastError) {
                        console.error('❌ Send error:', chrome.runtime.lastError);
                        showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                        return;
                    }

                    console.log('📨 Response:', response);

                    if (response && response.success) {
                        showStatus('✅ ' + response.message, 'success');
                    } else {
                        var errorMsg = response && response.error ? response.error : 'Unknown error';
                        showStatus('❌ ' + errorMsg, 'error');
                    }
                });
            });
        });
    }

    document.getElementById('captureImage').addEventListener('click', function() {
        captureFullPage('image');
    });

    document.getElementById('capturePDF').addEventListener('click', function() {
        captureFullPage('pdf');
    });

    console.log('🟢 Ready!');
});