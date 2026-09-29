console.log('🚀 Background service worker started!');

var recordingTabs = {};

// ============================================
// MESSAGE LISTENER
// ============================================
chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
    console.log('📨 Background received:', request.action || request.type);

    if (request.action === 'captureFullPageDebugger') {
        captureFullPageWithDebugger(request.tabId, request.format)
            .then(function(result) { sendResponse(result); })
            .catch(function(error) {
                sendResponse({ success: false, error: error.message });
            });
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

    if (request.type === 'download-recording') {
        chrome.downloads.download({
            url: request.data,
            filename: 'recording-tab' + request.tabId + '-' + Date.now() + '.webm',
            saveAs: true
        }, function() {
            if (chrome.runtime.lastError) {
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else {
                sendResponse({ success: true });
            }
        });
        return true;
    }

    if (request.type === 'recording-error') {
        console.error('❌ Offscreen recording error:', request.error);
        sendResponse({ success: true });
        return true;
    }

    if (request.action === 'startRecording') {
        startRecording(request.tabId)
            .then(function(result) { sendResponse(result); })
            .catch(function(error) { sendResponse({ success: false, error: error.message }); });
        return true;
    }

    if (request.action === 'stopRecording') {
        var targetTabId = request.tabId;
        if (!targetTabId && sender && sender.tab) {
            targetTabId = sender.tab.id;
        }
        stopRecording(targetTabId)
            .then(function(result) { sendResponse(result); })
            .catch(function(error) { sendResponse({ success: false, error: error.message }); });
        return true;
    }

    if (request.action === 'getRecordingStatus') {
        sendResponse({ isRecording: !!recordingTabs[request.tabId] });
        return true;
    }
});

// ============================================
// FULL PAGE CAPTURE — Debugger + Content Script
// ============================================
async function captureFullPageWithDebugger(tabId, format) {
    if (!tabId) {
        throw new Error('No tabId provided');
    }

    var debuggee = { tabId: tabId };
    var attached = false;

    try {
        // ============================================
        // STEP 1: Content script-এ prepareForCapture পাঠান
        // (lazy images load + scroll করে render)
        // ============================================
        console.log('📤 Step 1: Sending prepareForCapture to content script...');

        try {
            var prepareResult = await new Promise(function(resolve, reject) {
                chrome.tabs.sendMessage(tabId, {
                    action: 'prepareForCapture'
                }, function(response) {
                    if (chrome.runtime.lastError) {
                        console.log('⚠️ Content script not ready, injecting...');
                        // Content script inject করুন
                        chrome.scripting.executeScript({
                            target: { tabId: tabId },
                            files: ['content.js']
                        }, function() {
                            if (chrome.runtime.lastError) {
                                reject(new Error('Script injection failed: ' + chrome.runtime.lastError.message));
                                return;
                            }
                            // আবার try করুন
                            setTimeout(function() {
                                chrome.tabs.sendMessage(tabId, {
                                    action: 'prepareForCapture'
                                }, function(resp2) {
                                    if (chrome.runtime.lastError) {
                                        reject(new Error('Content script unreachable: ' + chrome.runtime.lastError.message));
                                    } else {
                                        resolve(resp2);
                                    }
                                });
                            }, 300);
                        });
                    } else {
                        resolve(response);
                    }
                });
            });

            console.log('✅ Content script prepared:', prepareResult);
            // Extra wait for images
            await new Promise(function(r) { setTimeout(r, 800); });

        } catch (e) {
            console.log('⚠️ Content script preparation failed:', e.message);
            // Continue anyway — debugger will still capture
        }

        // ============================================
        // STEP 2: Debugger attach
        // ============================================
        console.log('📤 Step 2: Attaching debugger...');

        await new Promise(function(resolve, reject) {
            chrome.debugger.attach(debuggee, '1.3', function() {
                if (chrome.runtime.lastError) {
                    reject(new Error('Debugger attach failed: ' + chrome.runtime.lastError.message));
                } else {
                    attached = true;
                    resolve();
                }
            });
        });

        console.log('✅ Debugger attached');

        await sendDebuggerCommand(debuggee, 'Page.enable', {});

        // ============================================
        // STEP 2.5: Set device metrics (IMPORTANT — prevents blank space)
        // ============================================
        console.log('📐 Setting device metrics for consistent rendering...');

        try {
            var initialMetrics = await sendDebuggerCommand(debuggee, 'Page.getLayoutMetrics', {});
            var initialViewport = Math.ceil(
                (initialMetrics.layoutViewport && initialMetrics.layoutViewport.clientWidth) ||
                (initialMetrics.visualViewport && initialMetrics.visualViewport.clientWidth) ||
                1440
            );

            await sendDebuggerCommand(debuggee, 'Emulation.setDeviceMetricsOverride', {
                width: initialViewport,
                height: 1080,
                deviceScaleFactor: 1,
                mobile: false,
                screenWidth: initialViewport,
                screenHeight: 1080
            });

            console.log('✅ Device metrics set:', initialViewport, 'x 1080 @ 1x');
            await new Promise(function(r) { setTimeout(r, 500); });

        } catch (e) {
            console.log('⚠️ Device metrics setup failed:', e.message);
        }

        // ============================================
        // STEP 3: Fix fixed/sticky elements
        // ============================================
        console.log('🔧 Step 3: Fixing fixed/sticky elements...');

        try {
            var fixResult = await sendDebuggerCommand(debuggee, 'Runtime.evaluate', {
                expression: `(function() {
            var modified = [];
            var all = document.querySelectorAll('*');
            for (var i = 0; i < all.length; i++) {
                var el = all[i];
                if (el.tagName === 'BODY' || el.tagName === 'HTML') continue;
                
                var style = window.getComputedStyle(el);
                var backup = {};
                var changed = false;
                
                if (style.position === 'fixed' || style.position === 'sticky') {
                    backup.position = el.style.position;
                    backup.top = el.style.top;
                    backup.left = el.style.left;
                    backup.right = el.style.right;
                    backup.bottom = el.style.bottom;
                    el.style.position = 'absolute';
                    changed = true;
                }
                
                if (style.backgroundAttachment === 'fixed') {
                    backup.backgroundAttachment = el.style.backgroundAttachment;
                    el.style.backgroundAttachment = 'scroll';
                    changed = true;
                }
                
                if (changed) {
                    modified.push({ element: el, backup: backup });
                }
            }
            window.__ext_debugger_modified__ = modified;
            return modified.length;
        })()`,
                returnByValue: true
            });

            console.log('✅ Fixed', fixResult.result.value, 'elements');
            await new Promise(function(r) { setTimeout(r, 500); });

        } catch (e) {
            console.log('⚠️ Fixed element fix failed:', e.message);
        }

        // ============================================
        // STEP 4: Layout metrics
        // ============================================
        var metrics = await sendDebuggerCommand(debuggee, 'Page.getLayoutMetrics', {});

        var contentSize = metrics.cssContentSize || metrics.contentSize;
        var width = Math.ceil(contentSize.width);
        var height = Math.ceil(contentSize.height);

        // Viewport width clamp
        var viewportWidth = Math.ceil(
            (metrics.layoutViewport && metrics.layoutViewport.clientWidth) ||
            (metrics.visualViewport && metrics.visualViewport.clientWidth) ||
            width
        );

        console.log('📐 Content:', width, 'x', height);
        console.log('📐 Viewport:', viewportWidth);

        if (width > viewportWidth && viewportWidth > 0) {
            console.log('⚠️ Clamping width:', width, '→', viewportWidth);
            width = viewportWidth;
        }

        console.log('📐 Final size:', width, 'x', height);

        // ============================================
        // STEP 5: Full page screenshot
        // ============================================
        var screenshot = await sendDebuggerCommand(debuggee, 'Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: true,
            clip: {
                x: 0,
                y: 0,
                width: width,
                height: height,
                scale: 1
            },
            optimizeForSpeed: false
        });

        console.log('✅ Screenshot captured, base64 length:', screenshot.data.length);

        // ============================================
        // STEP 6: Restore
        // ============================================
        try {
            // Clear device metrics
            await sendDebuggerCommand(debuggee, 'Emulation.clearDeviceMetricsOverride', {});
            console.log('✅ Device metrics cleared');
        } catch (e) {
            console.log('⚠️ Clear metrics failed:', e.message);
        }

        try {
            await sendDebuggerCommand(debuggee, 'Runtime.evaluate', {
                expression: `(function() {
            var modified = window.__ext_debugger_modified__ || [];
            modified.forEach(function(item) {
                var el = item.element;
                var backup = item.backup;
                if (backup.position !== undefined) el.style.position = backup.position || '';
                if (backup.top !== undefined) el.style.top = backup.top || '';
                if (backup.left !== undefined) el.style.left = backup.left || '';
                if (backup.right !== undefined) el.style.right = backup.right || '';
                if (backup.bottom !== undefined) el.style.bottom = backup.bottom || '';
                if (backup.backgroundAttachment !== undefined) 
                    el.style.backgroundAttachment = backup.backgroundAttachment || '';
            });
            delete window.__ext_debugger_modified__;
            return true;
        })()`,
                returnByValue: true
            });
            console.log('✅ Elements restored');
        } catch (e) {
            console.log('⚠️ Restore failed:', e.message);
        }

        // Tell content script to restore
        try {
            await new Promise(function(resolve) {
                chrome.tabs.sendMessage(tabId, {
                    action: 'restoreAfterCapture'
                }, function() {
                    resolve();
                });
            });
        } catch (e) {}

        // Detach
        await new Promise(function(resolve) {
            chrome.debugger.detach(debuggee, function() {
                attached = false;
                resolve();
            });
        });

        // ============================================
        // STEP 7: Download (unchanged)
        // ============================================
        var timestamp = Date.now();

        if (format === 'pdf') {
            console.log('📄 Requesting PDF generation...');

            var pdfBase64 = await new Promise(function(resolve, reject) {
                chrome.runtime.sendMessage({
                    type: 'generate-pdf',
                    pngBase64: screenshot.data,
                    width: width,
                    height: height
                }, function(response) {
                    if (chrome.runtime.lastError) {
                        reject(new Error('PDF generation failed: ' + chrome.runtime.lastError.message));
                    } else if (response && response.success) {
                        resolve(response.pdfBase64);
                    } else {
                        reject(new Error(response ? response.error : 'PDF generation failed'));
                    }
                });
            });

            var pdfDataUrl = 'data:application/pdf;base64,' + pdfBase64;
            await downloadFile(pdfDataUrl, 'screenshot-' + timestamp + '.pdf');

        } else {
            var pngDataUrl = 'data:image/png;base64,' + screenshot.data;
            await downloadFile(pngDataUrl, 'screenshot-' + timestamp + '.png');
        }

        return { success: true, message: 'Downloaded as ' + format.toUpperCase() };
        // ============================================
        // STEP 7: Download
        // ============================================
        var timestamp = Date.now();

        if (format === 'pdf') {
            console.log('📄 Requesting PDF generation...');

            var pdfBase64 = await new Promise(function(resolve, reject) {
                chrome.runtime.sendMessage({
                    type: 'generate-pdf',
                    pngBase64: screenshot.data,
                    width: width,
                    height: height
                }, function(response) {
                    if (chrome.runtime.lastError) {
                        reject(new Error('PDF generation failed: ' + chrome.runtime.lastError.message));
                    } else if (response && response.success) {
                        resolve(response.pdfBase64);
                    } else {
                        reject(new Error(response ? response.error : 'PDF generation failed'));
                    }
                });
            });

            var pdfDataUrl = 'data:application/pdf;base64,' + pdfBase64;
            await downloadFile(pdfDataUrl, 'screenshot-' + timestamp + '.pdf');

        } else {
            var pngDataUrl = 'data:image/png;base64,' + screenshot.data;
            await downloadFile(pngDataUrl, 'screenshot-' + timestamp + '.png');
        }

        return { success: true, message: 'Downloaded as ' + format.toUpperCase() };

    } catch (error) {
        console.error('❌ Capture error:', error);

        if (attached) {
            try {
                chrome.debugger.detach(debuggee, function() {});
            } catch (e) {}
        }

        throw error;
    }
}

function sendDebuggerCommand(debuggee, method, params) {
    return new Promise(function(resolve, reject) {
        chrome.debugger.sendCommand(debuggee, method, params, function(result) {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
            } else {
                resolve(result);
            }
        });
    });
}

function downloadFile(url, filename) {
    return new Promise(function(resolve, reject) {
        chrome.downloads.download({
            url: url,
            filename: filename,
            saveAs: true
        }, function(downloadId) {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
            } else {
                resolve(downloadId);
            }
        });
    });
}

// ============================================
// START RECORDING (unchanged)
// ============================================
async function startRecording(tabId) {
    try {
        if (!tabId) return { success: false, error: 'No tabId provided' };
        if (recordingTabs[tabId]) return { success: false, error: 'Already recording' };

        var existingContexts = await chrome.runtime.getContexts({
            contextTypes: ['OFFSCREEN_DOCUMENT']
        });

        if (existingContexts.length === 0) {
            await chrome.offscreen.createDocument({
                url: 'offscreen.html',
                reasons: ['USER_MEDIA'],
                justification: 'Recording tab content'
            });
        }

        const streamId = await chrome.tabCapture.getMediaStreamId({
            targetTabId: tabId
        });

        await new Promise(function(resolve) {
            chrome.runtime.sendMessage({
                type: 'start-recording',
                streamId: streamId,
                tabId: tabId
            }, function(response) {
                if (chrome.runtime.lastError) {
                    console.log('⚠️ Offscreen response error:', chrome.runtime.lastError.message);
                }
                resolve();
            });
        });

        recordingTabs[tabId] = true;

        try {
            await chrome.scripting.executeScript({
                target: { tabId: tabId },
                func: injectRecordingIndicator
            });
        } catch (e) {}

        return { success: true, message: 'Recording started' };

    } catch (error) {
        return { success: false, error: error.message };
    }
}

async function stopRecording(tabId) {
    try {
        if (!tabId) return { success: false, error: 'No tabId provided' };

        await new Promise(function(resolve) {
            chrome.runtime.sendMessage({
                type: 'stop-recording',
                tabId: tabId
            }, function(response) {
                if (chrome.runtime.lastError) {
                    console.log('⚠️ Offscreen stop error:', chrome.runtime.lastError.message);
                }
                resolve();
            });
        });

        delete recordingTabs[tabId];

        try {
            await chrome.scripting.executeScript({
                target: { tabId: tabId },
                func: removeRecordingIndicator
            });
        } catch (e) {}

        return { success: true, message: 'Recording stopped' };

    } catch (error) {
        return { success: false, error: error.message };
    }
}

function injectRecordingIndicator() {
    var existing = document.getElementById('__ext_rec_indicator');
    if (existing) existing.remove();

    if (!document.getElementById('__ext_rec_style')) {
        var style = document.createElement('style');
        style.id = '__ext_rec_style';
        style.textContent = '@keyframes __ext_rec_pulse { 0%,100%{opacity:1} 50%{opacity:0.3} }';
        document.head.appendChild(style);
    }

    var box = document.createElement('div');
    box.id = '__ext_rec_indicator';
    box.style.cssText = [
        'position: fixed',
        'top: 16px',
        'right: 16px',
        'z-index: 2147483647',
        'background: #f38ba8',
        'color: #1e1e2e',
        'padding: 10px 16px',
        'border-radius: 24px',
        'font-family: Arial, sans-serif',
        'font-size: 14px',
        'font-weight: bold',
        'cursor: pointer',
        'box-shadow: 0 4px 14px rgba(0,0,0,0.35)',
        'display: flex',
        'align-items: center',
        'gap: 8px',
        'user-select: none'
    ].join(';');

    box.innerHTML = '<span style="display:inline-block;width:10px;height:10px;background:#1e1e2e;border-radius:50%;animation:__ext_rec_pulse 1s infinite;"></span> RECORDING — Click to Stop';

    box.addEventListener('click', function() {
        chrome.runtime.sendMessage({
            action: 'stopRecording',
            tabId: null
        });
        box.remove();
    });

    document.documentElement.appendChild(box);
}

function removeRecordingIndicator() {
    var el = document.getElementById('__ext_rec_indicator');
    if (el) el.remove();
}

console.log('✅ Background ready!');