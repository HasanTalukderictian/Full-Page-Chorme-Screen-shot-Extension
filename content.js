(function() {
    console.log('📸 Content script loaded');

    // ============================================
    // jsPDF Library - Built directly into content script
    // ============================================
    (function(global) {
        function jsPDF(orientation, unit, format) {
            this.internal = {};
            this.internal.pages = [];
            this.internal.pageSize = { width: 595.28, height: 841.89 };

            if (format && format[0] && format[1]) {
                this.internal.pageSize.width = format[0];
                this.internal.pageSize.height = format[1];
            }

            this.internal.pages.push('');
            this.internal.currentPage = 0;
            this.internal.x = 0;
            this.internal.y = 0;
            this.internal.images = [];
        }

        jsPDF.prototype.addImage = function(imageData, format, x, y, width, height) {
            this.internal.images.push({
                data: imageData,
                format: format || 'PNG',
                x: x || 0,
                y: y || 0,
                width: width || 0,
                height: height || 0
            });
        };

        jsPDF.prototype.output = function(type) {
            try {
                var images = this.internal.images;
                if (images.length === 0) {
                    throw new Error('No images to output');
                }

                var img = images[0];
                var imgData = img.data;
                var imgWidth = img.width;
                var imgHeight = img.height;

                var base64Data = imgData;
                if (imgData.indexOf(',') !== -1) {
                    base64Data = imgData.split(',')[1];
                }

                var filter = '/DCTDecode';
                var colorSpace = '/DeviceRGB';
                var bitsPerComponent = 8;

                if (img.format === 'JPEG' || img.format === 'JPG') {
                    filter = '/DCTDecode';
                } else {
                    filter = '/FlateDecode';
                }

                var pdfContent = '';
                pdfContent += '%PDF-1.4\n';
                pdfContent += '1 0 obj\n';
                pdfContent += '<</Type/Catalog/Pages 2 0 R>>\n';
                pdfContent += 'endobj\n';
                pdfContent += '2 0 obj\n';
                pdfContent += '<</Type/Pages/Kids[3 0 R]/Count 1>>\n';
                pdfContent += 'endobj\n';

                var pdfW = imgWidth;
                var pdfH = imgHeight;
                pdfContent += '3 0 obj\n';
                pdfContent += '<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + pdfW + ' ' + pdfH + ']/Contents 4 0 R/Resources<</XObject<</I1 5 0 R>>>>>\n';
                pdfContent += 'endobj\n';
                pdfContent += '4 0 obj\n';
                pdfContent += '<</Length 50>>\n';
                pdfContent += 'stream\n';
                pdfContent += 'q\n' + pdfW + ' 0 0 ' + pdfH + ' 0 0 cm\n/I1 Do\nQ\n';
                pdfContent += 'endstream\n';
                pdfContent += 'endobj\n';
                pdfContent += '5 0 obj\n';
                pdfContent += '<</Type/XObject/Subtype/Image/Width ' + Math.round(imgWidth) + '/Height ' + Math.round(imgHeight) + '/ColorSpace ' + colorSpace + '/BitsPerComponent ' + bitsPerComponent + '/Filter ' + filter + '/Length ' + base64Data.length + '>>\n';
                pdfContent += 'stream\n';
                pdfContent += base64Data + '\n';
                pdfContent += 'endstream\n';
                pdfContent += 'endobj\n';
                pdfContent += 'xref\n';
                pdfContent += '0 6\n';
                pdfContent += '0000000000 65535 f \n';
                pdfContent += '0000000010 00000 n \n';
                pdfContent += '0000000057 00000 n \n';
                pdfContent += '0000000115 00000 n \n';
                pdfContent += '0000000230 00000 n \n';
                pdfContent += '0000000320 00000 n \n';
                pdfContent += 'trailer\n';
                pdfContent += '<</Size 6/Root 1 0 R>>\n';
                pdfContent += 'startxref\n';
                pdfContent += '500\n';
                pdfContent += '%%EOF\n';

                if (type === 'blob') {
                    return new Blob([pdfContent], { type: 'application/pdf' });
                }
                return pdfContent;
            } catch (e) {
                console.error('PDF generation error:', e);
                throw e;
            }
        };

        global.jspdf = { jsPDF: jsPDF };
        console.log('✅ Built-in jsPDF ready');
    })(window);

    // ============================================
    // Hide fixed/sticky elements temporarily
    // ============================================
    function hideFixedElements() {
        var fixedElements = [];
        var allElements = document.querySelectorAll('*');

        for (var i = 0; i < allElements.length; i++) {
            var el = allElements[i];
            var style = window.getComputedStyle(el);
            var position = style.position;

            // Check if element is fixed or sticky
            if (position === 'fixed' || position === 'sticky') {
                // Don't hide body or html
                if (el.tagName !== 'BODY' && el.tagName !== 'HTML') {
                    fixedElements.push({
                        element: el,
                        display: el.style.display,
                        visibility: el.style.visibility
                    });
                    el.style.display = 'none';
                }
            }
        }

        return fixedElements;
    }

    function showFixedElements(elements) {
        for (var i = 0; i < elements.length; i++) {
            var item = elements[i];
            item.element.style.display = item.display || '';
            item.element.style.visibility = item.visibility || '';
        }
    }

    chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
        if (request.action === 'captureFullPage') {
            captureFullPage(request.format)
                .then(function(result) { sendResponse(result); })
                .catch(function(error) { sendResponse({ success: false, error: error.message }); });
            return true;
        }
    });

    async function captureFullPage(format) {
        var hiddenElements = [];

        try {
            console.log('🔍 Starting capture for:', format);

            // Hide fixed/sticky elements before capturing
            hiddenElements = hideFixedElements();
            console.log('🔄 Hidden', hiddenElements.length, 'fixed/sticky elements');

            // Wait for render after hiding
            await new Promise(function(resolve) { setTimeout(resolve, 300); });

            var scrollWidth = Math.max(
                document.documentElement.scrollWidth,
                document.body.scrollWidth
            );
            var scrollHeight = Math.max(
                document.documentElement.scrollHeight,
                document.body.scrollHeight
            );
            var viewportHeight = window.innerHeight;
            var viewportWidth = window.innerWidth;

            console.log('📐 Page:', scrollWidth, 'x', scrollHeight);

            var numScreenshots = Math.ceil(scrollHeight / viewportHeight);
            var canvas = document.createElement('canvas');
            canvas.width = scrollWidth;
            canvas.height = scrollHeight;
            var ctx = canvas.getContext('2d');

            var originalScrollY = window.scrollY;

            for (var i = 0; i < numScreenshots; i++) {
                var scrollY = i * viewportHeight;
                window.scrollTo(0, scrollY);

                await new Promise(function(resolve) { setTimeout(resolve, 500); });

                console.log('📷 Capturing part', (i + 1), 'of', numScreenshots);

                var dataUrl = await captureVisibleTab();
                var img = new Image();
                img.src = dataUrl;
                await new Promise(function(resolve) { img.onload = resolve; });

                var yOffset = i * viewportHeight;
                ctx.drawImage(img, 0, yOffset, viewportWidth, viewportHeight);

                if (i < numScreenshots - 1) {
                    await new Promise(function(resolve) { setTimeout(resolve, 200); });
                }
            }

            window.scrollTo(0, originalScrollY);

            console.log('✅ Full image captured');

            if (format === 'pdf') {
                if (typeof window.jspdf === 'undefined' || !window.jspdf.jsPDF) {
                    throw new Error('jsPDF library not available');
                }

                var jsPDF = window.jspdf.jsPDF;
                var jpegDataUrl = canvas.toDataURL('image/jpeg', 0.95);

                var pdfWidth = canvas.width;
                var pdfHeight = canvas.height;

                var pdf = new jsPDF({
                    orientation: pdfHeight > pdfWidth ? 'portrait' : 'landscape',
                    unit: 'px',
                    format: [pdfWidth, pdfHeight]
                });

                pdf.addImage(jpegDataUrl, 'JPEG', 0, 0, pdfWidth, pdfHeight);
                var pdfBlob = pdf.output('blob');
                console.log('✅ PDF created, size:', pdfBlob.size);

                await downloadFile(pdfBlob, 'screenshot-' + Date.now() + '.pdf');
            } else {
                var pngBlob = await new Promise(function(resolve) { canvas.toBlob(resolve, 'image/png'); });
                await downloadFile(pngBlob, 'screenshot-' + Date.now() + '.png');
            }

            return { success: true, message: 'Downloaded as ' + format.toUpperCase() };
        } catch (error) {
            console.error('❌ Error:', error);
            return { success: false, error: error.message };
        } finally {
            // Always show hidden elements back
            showFixedElements(hiddenElements);
            console.log('🔄 Restored', hiddenElements.length, 'fixed/sticky elements');
        }
    }

    function captureVisibleTab() {
        return new Promise(function(resolve, reject) {
            chrome.runtime.sendMessage({ action: 'captureVisibleTab' }, function(response) {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                if (response && response.success) {
                    resolve(response.dataUrl);
                } else {
                    reject(new Error(response ? response.error : 'Failed to capture'));
                }
            });
        });
    }

    function downloadFile(blob, filename) {
        return new Promise(function(resolve, reject) {
            var url = URL.createObjectURL(blob);
            chrome.runtime.sendMessage({
                action: 'downloadFile',
                url: url,
                filename: filename,
                saveAs: true
            }, function(response) {
                URL.revokeObjectURL(url);
                if (response && response.success) {
                    resolve();
                } else {
                    reject(new Error('Download failed'));
                }
            });
        });
    }
})();