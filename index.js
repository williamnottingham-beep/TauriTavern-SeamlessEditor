(() => {
    'use strict';

    const MODULE = 'Expanded Text Editor';
    const CHAT_SELECTOR = '#chat';
    const EDITOR_SELECTOR = '.edit_textarea';
    const HIGHLIGHT_MATCH = 'sme-find-match';
    const HIGHLIGHT_ACTIVE = 'sme-find-active';

    const BLOCK_TAGS = new Set([
        'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT',
        'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
        'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL',
    ]);
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
    const INLINE_WRAPPER_TAGS = new Set([
        'EM', 'I', 'STRONG', 'B', 'U', 'S', 'DEL', 'STRIKE', 'SPAN', 'CODE', 'Q', 'MARK', 'SMALL', 'SUB', 'SUP', 'FONT',
    ]);
    const PRESERVE_HTML_INLINE_TAGS = new Set([
        'font', 'span', 'mark', 'small', 'sub', 'sup', 'kbd', 'abbr', 'cite', 'time',
    ]);
    const PRESERVE_HTML_BLOCK_TAGS = new Set([
        'details', 'summary', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'figure', 'figcaption',
    ]);

    const MIRRORED_ROOT_PROPS = [
        'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch',
        'font-variant', 'font-variant-numeric', 'font-feature-settings', 'font-variation-settings',
        'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-indent',
        'text-transform', 'text-shadow', 'text-rendering', 'color', 'direction', 'tab-size',
        'overflow-wrap', 'word-break',
    ];
    const MIRRORED_BLOCK_TAGS = [
        'p', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'ul', 'ol', 'li',
    ];
    const MIRRORED_INLINE_TAGS = [
        'q', 'em', 'i', 'strong', 'b', 'u', 's', 'del', 'code', 'a',
    ];
    const MIRRORED_BLOCK_PROPS = [
        'color', 'font-family', 'font-size', 'font-weight', 'font-style',
        'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-indent',
        'text-transform', 'text-shadow', 'text-decoration',
        'margin-top', 'margin-bottom',
        'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
        'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius',
        'background-color',
    ];
    const MIRRORED_INLINE_PROPS = [
        'color', 'font-family', 'font-size', 'font-weight', 'font-style',
        'letter-spacing', 'text-shadow', 'text-decoration', 'text-transform',
        'background-color', 'border-radius', 'padding-left', 'padding-right',
    ];
    const BLOCKED_ROOT_CUSTOM_PROPS = new Set([
        'display', 'position', 'inset', 'top', 'right', 'bottom', 'left',
        'width', 'max-width', 'min-width', 'height', 'max-height', 'min-height',
        'overflow', 'overflow-x', 'overflow-y', 'transform', 'z-index',
        'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
        'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    ]);

    const INTERACTIVE_SELECTOR = [
        'button', 'a', 'input', 'textarea', 'select', 'option', 'details', 'summary',
        '[contenteditable="true"]', '[role="button"]',
        '.mes_buttons', '.mes_edit_buttons', '.mes_reasoning_details',
        '.mes_reasoning_header', '.mes_reasoning_header_title', '.mes_reasoning',
        '.mes_reasoning_actions', '.mes_reasoning_summary', '.mes_reasoning_edit',
        '.mes_reasoning_edit_done', '.mes_reasoning_edit_cancel', '.mes_reasoning_copy',
        '.mes_reasoning_delete', '.mes_edit_add_reasoning', '.reasoning_edit_textarea',
        '.mes_reasoning_edit_buttons', '.mes_reasoning_content', '.mes_reasoning_body',
        '.mes_reasoning_text', '.mes_thoughts', '.mes_img', '.mes_img_container',
        '.mes_img_overlay', '.mesIDDisplay', '.mesIDDisplay_enabled',
        '.avatar', '.ch_name', 'video', 'audio', 'iframe',
        '.extraMesButtons', '.extraMesButtonsHint',
    ].join(',');

    // Reasoning UI has changed markup across SillyTavern releases and themes.
    // Inspect every ancestor up to the message card, rather than depending on one class.
    function isReasoningArea(target, messageElement) {
        let node = target instanceof Element ? target : null;
        while (node && node !== messageElement) {
            if (node.matches('details, summary, [data-reasoning], [data-thought], [class*="reasoning" i], [class*="thought" i], [class*="chain-of-thought" i]')) {
                return true;
            }
            node = node.parentElement;
        }
        return false;
    }

    let context;
    let settingsObserver;
    let initialized = false;
    let formatterPromise;
    let activeSession = null;

    function log(...args) {
        console.debug(`[${MODULE}]`, ...args);
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function escapeRegExp(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function escapeHtml(value) {
        return String(value)
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#39;');
    }

    function escapeAttr(value) {
        return String(value)
            .replaceAll('&', '&amp;')
            .replaceAll('"', '&quot;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;');
    }

    function getMessageIndex(messageElement) {
        const index = Number(messageElement?.getAttribute('mesid'));
        return Number.isInteger(index) && index >= 0 ? index : -1;
    }

    function getMessageTitle(messageElement) {
        const index = getMessageIndex(messageElement);
        const chatMessage = index >= 0 ? context?.chat?.[index] : null;
        const name = chatMessage?.name
            || messageElement.querySelector('.name_text')?.textContent?.trim()
            || messageElement.querySelector('.ch_name')?.textContent?.trim()
            || (chatMessage?.is_user ? context?.name1 : context?.name2)
            || 'Message';
        return name;
    }

    function hideClickToEditSetting() {
        const input = document.querySelector('#click_to_edit');
        if (!input) return;

        let settingRow = input.closest('label')
            || document.querySelector('label[for="click_to_edit"]');

        if (!settingRow) {
            let candidate = input.parentElement;
            for (let depth = 0; candidate && depth < 4; depth++, candidate = candidate.parentElement) {
                const text = (candidate.innerText || candidate.textContent || '').replace(/\s+/g, ' ').trim();
                if (/click to edit/i.test(text) && candidate.querySelectorAll('input').length <= 1) {
                    settingRow = candidate;
                    break;
                }
            }
        }

        if (settingRow) settingRow.classList.add('sme-hidden-setting');
        input.classList.add('sme-hidden-setting');

        if (input.checked) {
            input.checked = false;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }

        if (context?.power_user?.click_to_edit) {
            context.power_user.click_to_edit = false;
            context.saveSettingsDebounced?.();
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Theme / Custom CSS / Computed Font Mirroring                       */
    /* ------------------------------------------------------------------ */

    function splitSelectorList(selectorText) {
        const parts = [];
        let current = '';
        let parenDepth = 0;
        let bracketDepth = 0;
        let quote = '';
        for (let i = 0; i < selectorText.length; i++) {
            const ch = selectorText[i];
            if (quote) {
                current += ch;
                if (ch === '\\' && i + 1 < selectorText.length) {
                    current += selectorText[++i];
                } else if (ch === quote) {
                    quote = '';
                }
                continue;
            }
            if (ch === '"' || ch === "'") {
                quote = ch;
                current += ch;
            } else if (ch === '(') {
                parenDepth++;
                current += ch;
            } else if (ch === ')') {
                parenDepth = Math.max(0, parenDepth - 1);
                current += ch;
            } else if (ch === '[') {
                bracketDepth++;
                current += ch;
            } else if (ch === ']') {
                bracketDepth = Math.max(0, bracketDepth - 1);
                current += ch;
            } else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
                if (current.trim()) parts.push(current.trim());
                current = '';
            } else {
                current += ch;
            }
        }
        if (current.trim()) parts.push(current.trim());
        return parts;
    }

    function rewriteMesTextSelector(selector, messageText) {
        if (selector.includes('.sme-')) return null;
        const tokenPattern = /\.mes_text(?![\w-])/g;
        let match;
        let lastIndex = -1;
        while ((match = tokenPattern.exec(selector)) !== null) {
            lastIndex = match.index;
        }
        if (lastIndex === -1) return null;

        let splitAt = lastIndex + '.mes_text'.length;
        let bracketDepth = 0;
        let parenDepth = 0;
        while (splitAt < selector.length) {
            const ch = selector[splitAt];
            if (ch === '[') {
                bracketDepth++;
                splitAt++;
                continue;
            }
            if (ch === ']') {
                bracketDepth = Math.max(0, bracketDepth - 1);
                splitAt++;
                continue;
            }
            if (ch === '(') {
                parenDepth++;
                splitAt++;
                continue;
            }
            if (ch === ')') {
                parenDepth = Math.max(0, parenDepth - 1);
                splitAt++;
                continue;
            }
            if (bracketDepth > 0 || parenDepth > 0) {
                splitAt++;
                continue;
            }
            if (ch === ' ' || ch === '>' || ch === '+' || ch === '~') break;
            if (ch === ':' && selector[splitAt + 1] === ':') break;
            splitAt++;
        }

        const prefix = selector.slice(0, splitAt).trim();
        const suffix = selector.slice(splitAt);
        try {
            if (!messageText.matches(prefix)) return null;
        } catch {
            return null;
        }

        return {
            rewritten: `.sme-modal .sme-wysiwyg-view${suffix}`,
            isRoot: suffix.trim() === '',
        };
    }

    function sanitizeRootDeclarations(styleDeclaration) {
        const decls = [];
        for (let i = 0; i < styleDeclaration.length; i++) {
            const prop = styleDeclaration[i];
            if (BLOCKED_ROOT_CUSTOM_PROPS.has(prop)) continue;
            const value = styleDeclaration.getPropertyValue(prop);
            const priority = styleDeclaration.getPropertyPriority(prop);
            if (value) {
                decls.push(`${prop}: ${value}${priority ? ' !important' : ''};`);
            }
        }
        return decls.join(' ');
    }

    function collectCssRules(rules, messageText, out) {
        for (const rule of Array.from(rules || [])) {
            if (rule.type === 1 /* CSSRule.STYLE_RULE */) {
                const rawSelectors = splitSelectorList(rule.selectorText || '');
                const rootSelectors = [];
                const childSelectors = [];
                for (const sel of rawSelectors) {
                    const mapped = rewriteMesTextSelector(sel, messageText);
                    if (!mapped) continue;
                    if (mapped.isRoot) rootSelectors.push(mapped.rewritten);
                    else childSelectors.push(mapped.rewritten);
                }
                if (rootSelectors.length) {
                    const body = sanitizeRootDeclarations(rule.style);
                    if (body) out.push(`${rootSelectors.join(', ')} { ${body} }`);
                }
                if (childSelectors.length) {
                    const body = rule.style.cssText;
                    if (body) out.push(`${childSelectors.join(', ')} { ${body} }`);
                }
            } else if (rule.type === 4 /* CSSRule.MEDIA_RULE */ && rule.cssRules) {
                if (window.matchMedia && !window.matchMedia(rule.conditionText).matches) continue;
                collectCssRules(rule.cssRules, messageText, out);
            } else if (rule.type === 12 /* CSSRule.SUPPORTS_RULE */ && rule.cssRules) {
                if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports(rule.conditionText)) continue;
                collectCssRules(rule.cssRules, messageText, out);
            }
        }
    }

    function buildMirroredCustomCss(messageText) {
        const out = [];
        for (const sheet of Array.from(document.styleSheets || [])) {
            if (sheet.ownerNode?.closest?.('.sme-backdrop')) continue;
            let rules;
            try {
                rules = sheet.cssRules;
            } catch {
                // Skip cross-origin stylesheets (e.g. external Google Fonts sheets).
                continue;
            }
            if (!rules) continue;
            collectCssRules(rules, messageText, out);
        }
        return out.join('\n');
    }

    function serializeComputedProps(computed, props) {
        const decls = [];
        for (const prop of props) {
            const value = computed.getPropertyValue(prop);
            if (!value) continue;
            if (prop === 'text-shadow' && value === 'none') continue;
            if (prop === 'background-color' && (value === 'rgba(0, 0, 0, 0)' || value === 'transparent')) continue;
            if ((prop === 'padding-left' || prop === 'padding-right') && value === '0px') continue;
            if (prop === 'border-radius' && value === '0px') continue;
            decls.push(`${prop}: ${value};`);
        }
        return decls.join(' ');
    }

    function buildMirroredComputedCss(messageText) {
        const rules = [];
        const rootStyle = getComputedStyle(messageText);
        const rootDecls = serializeComputedProps(rootStyle, MIRRORED_ROOT_PROPS);
        if (rootDecls) {
            rules.push(`:where(.sme-modal .sme-wysiwyg-view) { ${rootDecls} }`);
        }

        const probeHost = document.createElement('div');
        probeHost.setAttribute('aria-hidden', 'true');
        probeHost.style.cssText = 'position:absolute;left:-9999px;top:0;width:600px;visibility:hidden;pointer-events:none;';
        let probeAppended = false;
        const probes = new Map();

        function ensureProbe(tag) {
            if (probes.has(tag)) return probes.get(tag);
            if (!probeAppended) {
                messageText.appendChild(probeHost);
                probeAppended = true;
            }
            let target;
            if (tag === 'p') {
                // Use the middle <p> so :first-child / :last-child rules don't zero out paragraph spacing.
                const p1 = document.createElement('p');
                const p2 = document.createElement('p');
                const p3 = document.createElement('p');
                p1.textContent = p2.textContent = p3.textContent = 'x';
                probeHost.append(p1, p2, p3);
                target = p2;
            } else if (tag === 'li') {
                const ul = document.createElement('ul');
                const li = document.createElement('li');
                li.textContent = 'x';
                ul.appendChild(li);
                probeHost.appendChild(ul);
                target = li;
            } else {
                target = document.createElement(tag);
                if (tag !== 'hr') target.textContent = 'x';
                probeHost.appendChild(target);
            }
            probes.set(tag, target);
            return target;
        }

        function findBestSampleElement(tag) {
            if (tag === 'p') {
                const ps = messageText.querySelectorAll('p');
                if (ps.length >= 3) return ps[1];
                if (ps.length >= 1) return ps[0];
                return ensureProbe(tag);
            }
            return messageText.querySelector(tag) || ensureProbe(tag);
        }

        try {
            for (const tag of MIRRORED_BLOCK_TAGS) {
                const el = findBestSampleElement(tag);
                const decls = serializeComputedProps(getComputedStyle(el), MIRRORED_BLOCK_PROPS);
                if (decls) {
                    rules.push(`:where(.sme-modal .sme-wysiwyg-view ${tag}) { ${decls} }`);
                }
            }
            for (const tag of MIRRORED_INLINE_TAGS) {
                const el = findBestSampleElement(tag);
                const decls = serializeComputedProps(getComputedStyle(el), MIRRORED_INLINE_PROPS);
                if (decls) {
                    rules.push(`:where(.sme-modal .sme-wysiwyg-view ${tag}) { ${decls} }`);
                }
            }
        } finally {
            if (probeAppended) probeHost.remove();
        }

        return rules.join('\n');
    }

    function captureStyleMirror(messageText) {
        return {
            computedCss: buildMirroredComputedCss(messageText),
            customCss: buildMirroredCustomCss(messageText),
        };
    }

    function ensureReadableSaveButton(saveBtn) {
        const bg = getComputedStyle(saveBtn).backgroundColor;
        const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
        if (!match) return;
        const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
        // Relative perceptual luminance (0 = black, 1 = white)
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        saveBtn.style.color = luminance > 0.52 ? '#14171f' : '#f8fafc';
    }

    function getFormatter() {
        if (!formatterPromise) {
            formatterPromise = import('/script.js')
                .then(module => typeof module.messageFormatting === 'function' ? module.messageFormatting : null)
                .catch(error => {
                    console.warn(`[${MODULE}] Could not import SillyTavern's message formatter; using a basic preview.`, error);
                    return null;
                });
        }
        return formatterPromise;
    }

    function basicMarkdownPreview(raw) {
        let html = escapeHtml(raw);
        html = html.replace(/^######\s+(.+)$/gm, '<h6>$1</h6>')
            .replace(/^#####\s+(.+)$/gm, '<h5>$1</h5>')
            .replace(/^####\s+(.+)$/gm, '<h4>$1</h4>')
            .replace(/^###\s+(.+)$/gm, '<h3>$1</h3>')
            .replace(/^##\s+(.+)$/gm, '<h2>$1</h2>')
            .replace(/^#\s+(.+)$/gm, '<h1>$1</h1>')
            .replace(/^&gt; ?(.+)$/gm, '<blockquote>$1</blockquote>')
            .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.+?)\*/g, '<em>$1</em>')
            .replace(/~~(.+?)~~/g, '<del>$1</del>')
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\n/g, '<br>');
        return html;
    }

    async function formatSource(raw, messageElement) {
        const formatter = await getFormatter();
        const index = getMessageIndex(messageElement);
        const message = context?.chat?.[index];
        if (!message || !formatter) return basicMarkdownPreview(raw);
        // The core formatter has a special first-message macro substitution path that may
        // update chat[0].mes as a side effect. Previewing source must not mutate saved chat data.
        const storedText = message.mes;
        try {
            return formatter(raw, message.name || (message.is_user ? context?.name1 : context?.name2) || '',
                !!message.is_system, !!message.is_user, index, {}, false);
        } catch (error) {
            console.warn(`[${MODULE}] Message formatting failed; using a basic preview.`, error);
            return basicMarkdownPreview(raw);
        } finally {
            if (context?.chat?.[index] && context.chat[index].mes !== storedText) {
                context.chat[index].mes = storedText;
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Formatting-preserving text patching & upgraded fallback serializer */
    /* ------------------------------------------------------------------ */

    function captureTextSnapshot(view) {
        const entries = [];
        const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
        let node;
        let totalLength = 0;
        while ((node = walker.nextNode())) {
            const value = node.nodeValue || '';
            entries.push({
                node,
                initialValue: value,
                start: totalLength,
            });
            totalLength += value.length;
        }
        return { entries, totalLength };
    }

    function observeViewStructure(session, view) {
        session.viewObserver?.disconnect();
        const observer = new MutationObserver(records => {
            if (session.suppressStructureObserver) return;
            for (const record of records) {
                if (record.type === 'childList') {
                    session.structuralEdit = true;
                    break;
                }
            }
        });
        observer.observe(view, { childList: true, subtree: true });
        session.viewObserver = observer;
    }

    function resetFormattedBaseline(session, rawValue) {
        session.initialRaw = rawValue;
        session.structuralEdit = false;
        session.viewDirty = false;
        session.textSnapshot = captureTextSnapshot(session.view);
        observeViewStructure(session, session.view);
    }

    function computeMinimalDiff(oldStr, newStr) {
        let prefix = 0;
        const minLen = Math.min(oldStr.length, newStr.length);
        while (prefix < minLen && oldStr.charCodeAt(prefix) === newStr.charCodeAt(prefix)) {
            prefix++;
        }
        let suffix = 0;
        const maxSuffix = minLen - prefix;
        while (
            suffix < maxSuffix
            && oldStr.charCodeAt(oldStr.length - 1 - suffix) === newStr.charCodeAt(newStr.length - 1 - suffix)
        ) {
            suffix++;
        }
        return {
            prefix,
            suffix,
            oldMid: oldStr.slice(prefix, oldStr.length - suffix),
            newMid: newStr.slice(prefix, newStr.length - suffix),
            leftCtx: oldStr.slice(Math.max(0, prefix - 24), prefix),
            rightCtx: oldStr.slice(oldStr.length - suffix, Math.min(oldStr.length, oldStr.length - suffix + 24)),
        };
    }

    function findBestRawMatch(raw, needle, leftCtx, rightCtx, expectedRatio, usedRanges) {
        const isPureInsert = needle.length === 0;
        const candidates = [
            { left: leftCtx, right: rightCtx },
            { left: leftCtx.slice(-12), right: rightCtx.slice(0, 12) },
            { left: leftCtx.slice(-6), right: rightCtx.slice(0, 6) },
        ];
        if (!isPureInsert) {
            candidates.push({ left: '', right: '' });
        }

        for (const ctx of candidates) {
            const pattern = ctx.left + needle + ctx.right;
            if (!pattern) continue;
            const matches = [];
            let from = 0;
            while (from <= raw.length - pattern.length) {
                const idx = raw.indexOf(pattern, from);
                if (idx === -1) break;
                const start = idx + ctx.left.length;
                const end = start + needle.length;
                const overlaps = usedRanges.some(range => (
                    isPureInsert
                        ? start >= range.start && start <= range.end
                        : start < range.end && end > range.start
                ));
                if (!overlaps) matches.push(start);
                from = idx + 1;
            }
            if (matches.length === 1) return matches[0];
            if (matches.length > 1) {
                const targetPos = expectedRatio * raw.length;
                matches.sort((a, b) => Math.abs(a - targetPos) - Math.abs(b - targetPos));
                return matches[0];
            }
        }
        return -1;
    }

    function tryPatchInitialRaw(session) {
        if (session.structuralEdit || !session.textSnapshot) return null;
        const { entries, totalLength } = session.textSnapshot;
        const raw = session.initialRaw;
        const patches = [];
        const usedRanges = [];
        let changedCount = 0;

        for (const entry of entries) {
            if (!entry.node.isConnected) return null;
            const currentValue = entry.node.nodeValue || '';
            if (currentValue === entry.initialValue) continue;
            changedCount++;

            const diff = computeMinimalDiff(entry.initialValue, currentValue);
            const expectedRatio = totalLength > 0 ? (entry.start + diff.prefix) / totalLength : 0;
            const start = findBestRawMatch(raw, diff.oldMid, diff.leftCtx, diff.rightCtx, expectedRatio, usedRanges);
            if (start === -1) return null;

            const end = start + diff.oldMid.length;
            usedRanges.push({ start, end });
            patches.push({ start, end, replacement: diff.newMid });
        }

        if (changedCount === 0) return raw;

        patches.sort((a, b) => b.start - a.start);
        let result = raw;
        for (const patch of patches) {
            result = result.slice(0, patch.start) + patch.replacement + result.slice(patch.end);
        }
        return result;
    }

    function hasMeaningfulAttrs(element) {
        for (const attr of Array.from(element.attributes)) {
            if (attr.name === 'contenteditable') continue;
            if (attr.name === 'class') {
                const hasNonSme = attr.value.split(/\s+/).some(cls => cls && !cls.startsWith('sme-'));
                if (hasNonSme) return true;
                continue;
            }
            return true;
        }
        return false;
    }

    function buildOpeningTag(element) {
        const tag = element.tagName.toLowerCase();
        const attrs = [];
        for (const attr of Array.from(element.attributes)) {
            if (attr.name === 'contenteditable') continue;
            if (attr.name === 'class') {
                const cleaned = attr.value
                    .split(/\s+/)
                    .filter(cls => cls && !cls.startsWith('sme-'))
                    .join(' ');
                if (!cleaned) continue;
                attrs.push(`class="${escapeAttr(cleaned)}"`);
                continue;
            }
            attrs.push(attr.value === '' ? attr.name : `${attr.name}="${escapeAttr(attr.value)}"`);
        }
        return attrs.length ? `<${tag} ${attrs.join(' ')}>` : `<${tag}>`;
    }

    function serializeInline(node) {
        if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
        if (node.nodeType !== Node.ELEMENT_NODE) return '';
        const element = node;
        const tag = element.tagName.toLowerCase();
        const value = Array.from(element.childNodes).map(serializeAny).join('');

        switch (tag) {
            case 'br': return '\n';
            case 'strong': case 'b': return value ? `**${value}**` : '';
            case 'em': case 'i': return value ? `*${value}*` : '';
            case 'u': return value ? `<u>${value}</u>` : '';
            case 'del': case 's': case 'strike': return value ? `~~${value}~~` : '';
            case 'q': return value;
            case 'code': return value.includes('\n') ? `\`\`\`\n${value}\n\`\`\`` : `\`${value}\``;
            case 'a': {
                if (element.hasAttribute('style') || element.hasAttribute('class')) {
                    return `${buildOpeningTag(element)}${value}</a>`;
                }
                const href = element.getAttribute('href');
                return href ? `[${value}](${href})` : value;
            }
            case 'img': {
                if (element.hasAttribute('style') || element.hasAttribute('class')) {
                    return buildOpeningTag(element);
                }
                const src = element.getAttribute('src') || '';
                const alt = element.getAttribute('alt') || '';
                return src ? `![${alt}](${src})` : '';
            }
            default:
                if (PRESERVE_HTML_INLINE_TAGS.has(tag) && (tag !== 'span' || hasMeaningfulAttrs(element))) {
                    return value ? `${buildOpeningTag(element)}${value}</${tag}>` : '';
                }
                return value;
        }
    }

    function serializeBlock(node) {
        const element = node;
        const tag = element.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) {
            const level = Number(tag[1]);
            return `${'#'.repeat(level)} ${serializeInlineChildren(element).trim()}`;
        }
        if (tag === 'blockquote') {
            return serializeBlockChildren(element).split('\n').map(line => line ? `> ${line}` : '>').join('\n');
        }
        if (tag === 'pre') {
            const code = element.querySelector('code');
            const language = code?.className.match(/language-([\w+-]+)/)?.[1] || '';
            const value = (code || element).textContent || '';
            return `\`\`\`${language}\n${value.replace(/^\n+|\n+$/g, '')}\n\`\`\``;
        }
        if (tag === 'ul' || tag === 'ol') {
            const items = Array.from(element.children).filter(child => child.tagName.toLowerCase() === 'li');
            return items.map((item, index) => {
                const marker = tag === 'ol' ? `${index + 1}. ` : '- ';
                const body = serializeBlockChildren(item).trim().replace(/\n/g, '\n  ');
                return `${marker}${body}`;
            }).join('\n');
        }
        if (tag === 'hr') return '---';
        if (PRESERVE_HTML_BLOCK_TAGS.has(tag)) {
            const inner = serializeBlockChildren(element);
            return `${buildOpeningTag(element)}${inner}</${tag}>`;
        }
        if (['p', 'div', 'section', 'article', 'main', 'header', 'footer'].includes(tag)) {
            const inner = serializeBlockChildren(element).trim();
            if (tag !== 'p' && hasMeaningfulAttrs(element)) {
                return `${buildOpeningTag(element)}${inner}</${tag}>`;
            }
            return inner;
        }
        return serializeInline(element).trim();
    }

    function serializeInlineChildren(element) {
        return Array.from(element.childNodes).map(serializeInline).join('');
    }

    function serializeBlockChildren(element) {
        const chunks = [];
        let inlineBuffer = '';
        const flushInline = () => {
            if (inlineBuffer) {
                chunks.push(inlineBuffer);
                inlineBuffer = '';
            }
        };
        for (const child of Array.from(element.childNodes)) {
            if (child.nodeType === Node.ELEMENT_NODE && /^(P|DIV|BLOCKQUOTE|PRE|UL|OL|H[1-6]|HR|SECTION|ARTICLE|DETAILS|TABLE|FIGURE)$/.test(child.tagName)) {
                flushInline();
                const block = serializeBlock(child);
                if (block) chunks.push(block);
            } else {
                inlineBuffer += serializeInline(child);
            }
        }
        flushInline();
        return chunks.join('\n\n');
    }

    function serializeAny(node) {
        if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
        if (node.nodeType !== Node.ELEMENT_NODE) return '';
        const tag = node.tagName.toLowerCase();
        if (['p', 'div', 'blockquote', 'pre', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'section', 'article', 'details', 'table', 'figure'].includes(tag)) {
            return serializeBlock(node);
        }
        return serializeInline(node);
    }

    function resolveFormattedRaw(session) {
        if (!session.viewDirty) return session.initialRaw;
        const patched = tryPatchInitialRaw(session);
        if (patched !== null) return patched;
        return serializeBlockChildren(session.view).replace(/\n{3,}/g, '\n\n').trim();
    }

    /* ------------------------------------------------------------------ */
    /*  Caret & text offset helpers                                        */
    /* ------------------------------------------------------------------ */

    function textOffsetFromClick(messageElement, event) {
        const renderedText = messageElement.querySelector('.mes_text');
        if (!renderedText) return 0;
        let visibleOffset = null;
        try {
            let node = null;
            let offset = 0;
            if (typeof document.caretPositionFromPoint === 'function') {
                const position = document.caretPositionFromPoint(event.clientX, event.clientY);
                node = position?.offsetNode ?? null;
                offset = position?.offset ?? 0;
            } else if (typeof document.caretRangeFromPoint === 'function') {
                const rangeAtPoint = document.caretRangeFromPoint(event.clientX, event.clientY);
                node = rangeAtPoint?.startContainer ?? null;
                offset = rangeAtPoint?.startOffset ?? 0;
            }
            if (node && renderedText.contains(node)) {
                const range = document.createRange();
                range.selectNodeContents(renderedText);
                range.setEnd(node, offset);
                visibleOffset = range.toString().length;
            }
        } catch {
            visibleOffset = null;
        }

        const visibleText = renderedText.innerText || renderedText.textContent || '';
        if (visibleOffset === null) {
            const rect = renderedText.getBoundingClientRect();
            const relativeY = rect.height > 0 ? clamp((event.clientY - rect.top) / rect.height, 0, 1) : 0;
            visibleOffset = Math.round(relativeY * visibleText.length);
        }
        return clamp(visibleOffset, 0, visibleText.length);
    }

    function getTextNodeLength(element) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node;
        let length = 0;
        while ((node = walker.nextNode())) length += node.nodeValue?.length ?? 0;
        return length;
    }

    function getCaretTextOffset(element) {
        const selection = window.getSelection();
        if (!selection?.rangeCount || !element.contains(selection.anchorNode)) return 0;
        try {
            const prefix = document.createRange();
            prefix.selectNodeContents(element);
            prefix.setEnd(selection.anchorNode, selection.anchorOffset);
            return prefix.toString().length;
        } catch {
            return 0;
        }
    }

    function setCaretAtTextOffset(element, targetOffset) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node;
        let remaining = Math.max(0, targetOffset);
        let lastTextNode = null;
        let placedRange = null;

        while ((node = walker.nextNode())) {
            lastTextNode = node;
            const length = node.nodeValue?.length ?? 0;
            if (remaining <= length) {
                const range = document.createRange();
                range.setStart(node, remaining);
                range.collapse(true);
                placedRange = range;
                break;
            }
            remaining -= length;
        }

        if (!placedRange) {
            placedRange = document.createRange();
            if (lastTextNode) {
                placedRange.setStart(lastTextNode, lastTextNode.nodeValue.length);
            } else {
                placedRange.selectNodeContents(element);
                placedRange.collapse(false);
            }
        }

        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(placedRange);
        return placedRange;
    }

    /* ------------------------------------------------------------------ */
    /*  Find & Replace inside the reading window                           */
    /* ------------------------------------------------------------------ */

    function collectFormattedTextMap(root) {
        const segments = [];
        let text = '';

        function appendNewline() {
            if (text.length > 0 && !text.endsWith('\n')) {
                text += '\n';
            }
        }

        function walk(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                const value = node.nodeValue || '';
                if (!value) return;
                const start = text.length;
                text += value;
                segments.push({ node, start, end: text.length });
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;
            const tag = node.tagName;
            if (SKIP_TAGS.has(tag)) return;
            if (tag === 'BR') {
                text += '\n';
                return;
            }
            const isBlock = node !== root && BLOCK_TAGS.has(tag);
            if (isBlock) appendNewline();
            for (const child of node.childNodes) walk(child);
            if (isBlock) appendNewline();
        }

        walk(root);
        return { text, segments };
    }

    function findOccurrences(haystack, needle, caseSensitive) {
        if (!needle) return [];
        const regex = new RegExp(escapeRegExp(needle), caseSensitive ? 'g' : 'gi');
        const matches = [];
        let match;
        while ((match = regex.exec(haystack)) !== null) {
            if (match[0].length === 0) {
                regex.lastIndex += 1;
                continue;
            }
            matches.push({ start: match.index, end: match.index + match[0].length });
        }
        return matches;
    }

    function findOverlappingSlices(segments, matchStart, matchEnd) {
        const slices = [];
        for (const seg of segments) {
            if (seg.end <= matchStart) continue;
            if (seg.start >= matchEnd) break;
            slices.push({
                node: seg.node,
                localStart: Math.max(0, matchStart - seg.start),
                localEnd: Math.min(seg.node.nodeValue.length, matchEnd - seg.start),
            });
        }
        return slices;
    }

    function buildRangeFromSlices(slices) {
        if (!slices.length) return null;
        try {
            const first = slices[0];
            const last = slices[slices.length - 1];
            const range = document.createRange();
            range.setStart(first.node, first.localStart);
            range.setEnd(last.node, last.localEnd);
            return range;
        } catch {
            return null;
        }
    }

    function clearHighlights() {
        if (typeof CSS === 'undefined' || !CSS.highlights) return;
        CSS.highlights.delete(HIGHLIGHT_MATCH);
        CSS.highlights.delete(HIGHLIGHT_ACTIVE);
    }

    function applyHighlights(session) {
        if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight !== 'function') return;
        if (!session || !session.findOpen || session.sourceMode || !session.findState.matches.length) {
            clearHighlights();
            return;
        }

        const otherRanges = [];
        const activeRanges = [];
        session.findState.matches.forEach((match, index) => {
            if (!match.range) return;
            if (index === session.findState.activeIndex) {
                activeRanges.push(match.range);
            } else {
                otherRanges.push(match.range);
            }
        });

        if (otherRanges.length) {
            CSS.highlights.set(HIGHLIGHT_MATCH, new Highlight(...otherRanges));
        } else {
            CSS.highlights.delete(HIGHLIGHT_MATCH);
        }

        if (activeRanges.length) {
            CSS.highlights.set(HIGHLIGHT_ACTIVE, new Highlight(...activeRanges));
        } else {
            CSS.highlights.delete(HIGHLIGHT_ACTIVE);
        }
    }

    function scrollMatchIntoView(session) {
        const state = session.findState;
        if (state.activeIndex < 0 || state.activeIndex >= state.matches.length) return;
        const match = state.matches[state.activeIndex];

        if (!session.sourceMode) {
            const range = match.range;
            if (!range) return;
            const rect = range.getBoundingClientRect();
            if (!rect || (rect.width === 0 && rect.height === 0)) return;
            const bodyRect = session.modalBody.getBoundingClientRect();
            const margin = 64;
            if (rect.top < bodyRect.top + margin || rect.bottom > bodyRect.bottom - margin) {
                const targetTop = bodyRect.top + (bodyRect.height * 0.35);
                session.modalBody.scrollTop += rect.top - targetTop;
            }
            return;
        }

        const textarea = session.sourceTextarea;
        textarea.setSelectionRange(match.start, match.end);
        if (textarea.scrollHeight <= textarea.clientHeight + 1) return;

        const style = getComputedStyle(textarea);
        const mirror = document.createElement('div');
        mirror.style.position = 'fixed';
        mirror.style.visibility = 'hidden';
        mirror.style.pointerEvents = 'none';
        mirror.style.left = '-9999px';
        mirror.style.top = '0';
        mirror.style.boxSizing = style.boxSizing;
        mirror.style.width = `${textarea.clientWidth}px`;
        mirror.style.padding = style.padding;
        mirror.style.border = style.border;
        mirror.style.font = style.font;
        mirror.style.letterSpacing = style.letterSpacing;
        mirror.style.lineHeight = style.lineHeight;
        mirror.style.whiteSpace = 'pre-wrap';
        mirror.style.wordBreak = 'break-word';
        mirror.style.overflowWrap = 'break-word';
        mirror.textContent = textarea.value.slice(0, match.start);
        const marker = document.createElement('span');
        marker.textContent = textarea.value.slice(match.start, match.end) || ' ';
        mirror.append(marker);
        document.body.append(mirror);
        const markerTop = marker.offsetTop;
        const markerHeight = marker.offsetHeight || 18;
        mirror.remove();

        if (markerTop < textarea.scrollTop + 24 || markerTop + markerHeight > textarea.scrollTop + textarea.clientHeight - 24) {
            textarea.scrollTop = Math.max(0, markerTop - textarea.clientHeight * 0.35);
        }
    }

    function syncFindBarUi(session) {
        const isOpen = Boolean(session.findOpen);
        session.findToggleBtn.classList.toggle('is-active', isOpen);
        session.findToggleBtn.setAttribute('aria-pressed', String(isOpen));
        session.findBar.classList.toggle('sme-find-hidden', !isOpen);

        const state = session.findState;
        if (session.findInput.value !== state.query) session.findInput.value = state.query;
        if (session.replaceInput.value !== state.replace) session.replaceInput.value = state.replace;

        session.caseBtn.classList.toggle('is-active', state.caseSensitive);
        session.caseBtn.setAttribute('aria-pressed', String(state.caseSensitive));

        const total = state.matches.length;
        if (state.statusText) {
            session.findCount.textContent = state.statusText;
        } else if (!state.query) {
            session.findCount.textContent = '';
        } else if (total === 0) {
            session.findCount.textContent = '0 / 0';
        } else {
            session.findCount.textContent = `${state.activeIndex + 1} / ${total}`;
        }

        const hasMatches = total > 0;
        session.prevBtn.disabled = !hasMatches;
        session.nextBtn.disabled = !hasMatches;
        session.replaceOneBtn.disabled = !hasMatches;
        session.replaceAllBtn.disabled = !hasMatches;
    }

    function refreshFindMatches(session, options = {}) {
        const { scroll = false, preserveIndex = false, minOffset = null } = options;
        const state = session.findState;

        if (!session.findOpen || !state.query) {
            state.matches = [];
            state.activeIndex = -1;
            syncFindBarUi(session);
            applyHighlights(session);
            return;
        }

        const prevIndex = state.activeIndex;
        let matches = [];

        if (session.sourceMode) {
            matches = findOccurrences(session.sourceTextarea.value, state.query, state.caseSensitive);
        } else {
            const { text, segments } = collectFormattedTextMap(session.view);
            const rawMatches = findOccurrences(text, state.query, state.caseSensitive);
            matches = rawMatches.map(item => {
                const slices = findOverlappingSlices(segments, item.start, item.end);
                return {
                    start: item.start,
                    end: item.end,
                    slices,
                    range: buildRangeFromSlices(slices),
                };
            }).filter(item => item.slices.length > 0);
        }

        state.matches = matches;
        if (!matches.length) {
            state.activeIndex = -1;
        } else if (typeof minOffset === 'number') {
            const nextIdx = matches.findIndex(item => item.start >= minOffset);
            state.activeIndex = nextIdx >= 0 ? nextIdx : 0;
        } else if (preserveIndex && prevIndex >= 0) {
            state.activeIndex = clamp(prevIndex, 0, matches.length - 1);
        } else {
            state.activeIndex = 0;
        }

        syncFindBarUi(session);
        applyHighlights(session);
        if (scroll && state.activeIndex >= 0) {
            scrollMatchIntoView(session);
        }
    }

    function stepFindMatch(session, delta) {
        const state = session.findState;
        if (!state.matches.length) {
            if (state.query) refreshFindMatches(session, { scroll: true });
            return;
        }
        state.statusText = '';
        state.activeIndex = (state.activeIndex + delta + state.matches.length) % state.matches.length;
        syncFindBarUi(session);
        applyHighlights(session);
        scrollMatchIntoView(session);
    }

    function createReplacementFragment(replacement) {
        const frag = document.createDocumentFragment();
        const parts = replacement.split('\n');
        parts.forEach((part, index) => {
            if (index > 0) frag.appendChild(document.createElement('br'));
            if (part.length > 0) frag.appendChild(document.createTextNode(part));
        });
        return frag;
    }

    function pruneEmptyInlineAncestors(node, root) {
        let current = node;
        while (current && current !== root) {
            const parent = current.parentElement;
            if (current.nodeType === Node.TEXT_NODE && current.nodeValue === '') {
                current.remove();
            } else if (current instanceof Element && INLINE_WRAPPER_TAGS.has(current.tagName) && current.childNodes.length === 0) {
                current.remove();
            } else {
                break;
            }
            current = parent;
        }
    }

    function replaceFormattedMatch(session, match, replacement) {
        const slices = match.slices;
        if (!slices?.length) return;
        const first = slices[0];
        const isMultiNode = slices.length > 1;

        for (let i = slices.length - 1; i >= 1; i--) {
            const slice = slices[i];
            if (!slice.node.isConnected) continue;
            slice.node.deleteData(slice.localStart, slice.localEnd - slice.localStart);
            if (slice.node.nodeValue.length === 0) {
                pruneEmptyInlineAncestors(slice.node, session.view);
            }
        }

        if (!first.node.isConnected) return;
        if (!replacement.includes('\n')) {
            first.node.replaceData(first.localStart, first.localEnd - first.localStart, replacement);
            if (isMultiNode && first.node.nodeValue.length === 0) {
                pruneEmptyInlineAncestors(first.node, session.view);
            }
        } else {
            session.structuralEdit = true;
            const range = document.createRange();
            range.setStart(first.node, first.localStart);
            range.setEnd(first.node, first.localEnd);
            range.deleteContents();
            range.insertNode(createReplacementFragment(replacement));
        }
    }

    function markDirty(session) {
        session.isDirty = true;
        session.modal.classList.add('sme-dirty');
    }

    function replaceCurrentMatch(session) {
        const state = session.findState;
        if (!state.matches.length || state.activeIndex < 0) return;
        const match = state.matches[state.activeIndex];
        const replacement = state.replace;
        const afterOffset = match.start + replacement.length;
        state.statusText = '';

        if (session.sourceMode) {
            const ta = session.sourceTextarea;
            ta.value = ta.value.slice(0, match.start) + replacement + ta.value.slice(match.end);
            session.sourceDirty = true;
        } else {
            replaceFormattedMatch(session, match, replacement);
            session.viewDirty = true;
        }

        markDirty(session);
        refreshFindMatches(session, { scroll: true, minOffset: afterOffset });
    }

    function replaceAllMatches(session) {
        const state = session.findState;
        if (!state.matches.length) return;
        const matches = state.matches;
        const count = matches.length;
        const replacement = state.replace;

        if (session.sourceMode) {
            const ta = session.sourceTextarea;
            let result = '';
            let cursor = 0;
            for (const match of matches) {
                result += ta.value.slice(cursor, match.start) + replacement;
                cursor = match.end;
            }
            result += ta.value.slice(cursor);
            ta.value = result;
            session.sourceDirty = true;
        } else {
            for (let i = matches.length - 1; i >= 0; i--) {
                replaceFormattedMatch(session, matches[i], replacement);
            }
            session.viewDirty = true;
        }

        markDirty(session);
        state.statusText = `Replaced ${count}`;
        refreshFindMatches(session, { scroll: false });
    }

    function getSingleLineSelection(session) {
        let selected = '';
        if (session.sourceMode) {
            const ta = session.sourceTextarea;
            if (ta.selectionEnd > ta.selectionStart) {
                selected = ta.value.slice(ta.selectionStart, ta.selectionEnd);
            }
        } else {
            const selection = window.getSelection?.();
            if (selection && !selection.isCollapsed && selection.rangeCount && session.view.contains(selection.anchorNode)) {
                selected = selection.toString();
            }
        }
        if (!selected || selected.includes('\n') || selected.length > 200) return '';
        return selected;
    }

    function openFind(session, targetMode = 'find') {
        const selected = getSingleLineSelection(session);
        session.findOpen = true;
        session.findState.statusText = '';
        if (selected) session.findState.query = selected;
        refreshFindMatches(session, { scroll: Boolean(selected) });

        const input = targetMode === 'replace' && session.findInput.value
            ? session.replaceInput
            : session.findInput;
        input.focus({ preventScroll: true });
        input.select();
    }

    function closeFind(session, returnFocus = true) {
        session.findOpen = false;
        session.findState.statusText = '';
        refreshFindMatches(session, { scroll: false });
        if (returnFocus) {
            const target = session.sourceMode ? session.sourceTextarea : session.view;
            target.focus({ preventScroll: true });
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Modal DOM construction & lifecycle                                 */
    /* ------------------------------------------------------------------ */

    function makeSearchIconSvg() {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');

        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', '11');
        circle.setAttribute('cy', '11');
        circle.setAttribute('r', '7');

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '20');
        line.setAttribute('y1', '20');
        line.setAttribute('x2', '16.2');
        line.setAttribute('y2', '16.2');

        svg.append(circle, line);
        return svg;
    }

    function makeActionBtn(className, label, icon, title = label) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sme-action ${className}`;
        btn.title = title;
        btn.setAttribute('aria-label', label);

        const iconSpan = document.createElement('span');
        iconSpan.className = 'sme-action-icon';
        iconSpan.setAttribute('aria-hidden', 'true');
        if (icon instanceof Node) iconSpan.append(icon);
        else iconSpan.textContent = icon;

        const labelSpan = document.createElement('span');
        labelSpan.className = 'sme-action-label';
        labelSpan.textContent = label;

        btn.append(iconSpan, labelSpan);
        return btn;
    }

    function makeFindBtn(className, text, title, ariaLabel = title) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sme-find-btn ${className}`;
        btn.textContent = text;
        btn.title = title;
        btn.setAttribute('aria-label', ariaLabel);
        return btn;
    }

    function buildModalSession(messageElement, editor, initialHtml, clickTextOffset, styleMirror, options = {}) {
        const isTextareaSession = Boolean(options.isTextareaSession);
        const backdrop = document.createElement('dialog');
        backdrop.className = 'sme-backdrop';
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-label', isTextareaSession ? 'Expanded text editor' : 'Message reader and editor');

        // Scoped mirrored styles (cleaned up automatically when backdrop is removed).
        if (styleMirror.computedCss) {
            const computedStyleTag = document.createElement('style');
            computedStyleTag.className = 'sme-mirrored-computed';
            computedStyleTag.textContent = styleMirror.computedCss;
            backdrop.append(computedStyleTag);
        }
        if (styleMirror.customCss) {
            const customStyleTag = document.createElement('style');
            customStyleTag.className = 'sme-mirrored-custom';
            customStyleTag.textContent = styleMirror.customCss;
            backdrop.append(customStyleTag);
        }

        const modal = document.createElement('div');
        modal.className = 'sme-modal';

        // Header
        const header = document.createElement('div');
        header.className = 'sme-modal-header';

        const titleGroup = document.createElement('div');
        titleGroup.className = 'sme-modal-title-group';
        const statusDot = document.createElement('span');
        statusDot.className = 'sme-status-dot';
        statusDot.setAttribute('aria-hidden', 'true');
        const titleText = document.createElement('span');
        titleText.className = 'sme-modal-title';
        titleText.textContent = isTextareaSession ? getTextareaTitle(editor) : getMessageTitle(messageElement);
        const modeTag = document.createElement('span');
        modeTag.className = 'sme-modal-mode-tag';
        modeTag.textContent = isTextareaSession ? 'Editing' : 'Reading';
        titleGroup.append(statusDot, titleText, modeTag);

        const actions = document.createElement('div');
        actions.className = 'sme-modal-actions';
        const sourceToggleBtn = makeActionBtn('sme-action-source', 'Source', '</>', 'Toggle source text view');
        sourceToggleBtn.setAttribute('aria-pressed', 'false');
        const findToggleBtn = makeActionBtn('sme-action-find', 'Find', makeSearchIconSvg(), 'Find & Replace (Ctrl+F)');
        findToggleBtn.setAttribute('aria-pressed', 'false');
        const cancelBtn = makeActionBtn('sme-action-cancel', 'Cancel', '×', 'Cancel (Esc)');
        const saveBtn = makeActionBtn('sme-action-save', 'Save', '✓', 'Save changes (Ctrl+Enter)');
        actions.append(sourceToggleBtn, findToggleBtn, cancelBtn, saveBtn);

        header.append(titleGroup, actions);

        // Collapsible Find & Replace bar
        const findBar = document.createElement('div');
        findBar.className = 'sme-find-bar sme-find-hidden';
        findBar.setAttribute('role', 'region');
        findBar.setAttribute('aria-label', 'Find and replace');

        const findRow = document.createElement('div');
        findRow.className = 'sme-find-row';
        const findInput = document.createElement('input');
        findInput.type = 'text';
        findInput.className = 'sme-find-input';
        findInput.placeholder = 'Find...';
        findInput.setAttribute('aria-label', 'Find text');
        findInput.spellcheck = false;
        const findCount = document.createElement('span');
        findCount.className = 'sme-find-count';
        findCount.setAttribute('aria-live', 'polite');
        const caseBtn = makeFindBtn('sme-find-case', 'Aa', 'Match case');
        caseBtn.setAttribute('aria-pressed', 'false');
        const prevBtn = makeFindBtn('sme-find-prev', '▲', 'Previous match (Shift+Enter)', 'Previous match');
        const nextBtn = makeFindBtn('sme-find-next', '▼', 'Next match (Enter)', 'Next match');
        findRow.append(findInput, findCount, caseBtn, prevBtn, nextBtn);

        const replaceRow = document.createElement('div');
        replaceRow.className = 'sme-find-row';
        const replaceInput = document.createElement('input');
        replaceInput.type = 'text';
        replaceInput.className = 'sme-replace-input';
        replaceInput.placeholder = 'Replace...';
        replaceInput.setAttribute('aria-label', 'Replace with');
        replaceInput.spellcheck = false;
        const replaceOneBtn = makeFindBtn('sme-replace-one', 'Replace', 'Replace current match');
        const replaceAllBtn = makeFindBtn('sme-replace-all', 'All', 'Replace all matches');
        const findCloseBtn = makeFindBtn('sme-find-close', '×', 'Close Find & Replace (Esc)', 'Close find and replace');
        replaceRow.append(replaceInput, replaceOneBtn, replaceAllBtn, findCloseBtn);

        findBar.append(findRow, replaceRow);

        // Scrollable reading body
        const modalBody = document.createElement('div');
        modalBody.className = 'sme-modal-body';
        const modalContent = document.createElement('div');
        modalContent.className = 'sme-modal-content';

        const view = document.createElement('div');
        view.className = 'sme-wysiwyg-view mes_text';
        view.contentEditable = 'true';
        view.setAttribute('role', 'textbox');
        view.setAttribute('aria-multiline', 'true');
        view.setAttribute('aria-label', 'Formatted message editor');
        view.spellcheck = true;
        view.innerHTML = initialHtml;

        const sourceTextarea = document.createElement('textarea');
        sourceTextarea.className = 'sme-source-textarea sme-hidden';
        sourceTextarea.setAttribute('aria-label', 'Raw message source editor');
        sourceTextarea.spellcheck = true;
        sourceTextarea.value = editor.value;

        modalContent.append(view, sourceTextarea);
        modalBody.append(modalContent);
        modal.append(header, findBar, modalBody);
        backdrop.append(modal);

        const session = {
            messageElement,
            editor,
            backdrop,
            modal,
            modeTag,
            sourceToggleBtn,
            findToggleBtn,
            cancelBtn,
            saveBtn,
            findBar,
            findInput,
            findCount,
            caseBtn,
            prevBtn,
            nextBtn,
            replaceInput,
            replaceOneBtn,
            replaceAllBtn,
            findCloseBtn,
            modalBody,
            view,
            sourceTextarea,
            originalRawAtOpen: editor.value,
            initialRaw: editor.value,
            sourceMode: isTextareaSession,
            isTextareaSession,
            findOpen: false,
            viewDirty: false,
            sourceDirty: false,
            isDirty: false,
            structuralEdit: false,
            suppressStructureObserver: false,
            textSnapshot: null,
            viewObserver: null,
            clickTextOffset,
            closing: false,
            findState: {
                query: '',
                replace: '',
                caseSensitive: false,
                matches: [],
                activeIndex: -1,
                statusText: '',
            },
        };

        if (isTextareaSession) {
            updateModeUi(session);
        } else {
            resetFormattedBaseline(session, editor.value);
        }

        // Wire editing events
        view.addEventListener('input', () => {
            session.viewDirty = true;
            markDirty(session);
            if (session.findOpen && session.findState.query) {
                refreshFindMatches(session, { scroll: false, preserveIndex: true });
            }
        });

        sourceTextarea.addEventListener('input', () => {
            session.sourceDirty = true;
            if (session.isTextareaSession) {
                session.isDirty = sourceTextarea.value !== session.originalRawAtOpen;
                session.modal.classList.toggle('sme-dirty', session.isDirty);
            } else if (sourceTextarea.value !== session.originalRawAtOpen) {
                markDirty(session);
            }
            if (session.findOpen && session.findState.query) {
                refreshFindMatches(session, { scroll: false, preserveIndex: true });
            }
        });

        // Wire header actions
        sourceToggleBtn.addEventListener('click', () => void toggleSourceMode(session));
        findToggleBtn.addEventListener('click', () => {
            if (session.findOpen) closeFind(session, true);
            else openFind(session, 'find');
        });
        cancelBtn.addEventListener('click', () => attemptCancel(session, false));
        saveBtn.addEventListener('click', () => saveAndClose(session));

        // Wire find bar actions
        findInput.addEventListener('input', () => {
            session.findState.query = findInput.value;
            session.findState.statusText = '';
            refreshFindMatches(session, { scroll: true });
        });
        findInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                stepFindMatch(session, event.shiftKey ? -1 : 1);
            }
        });
        replaceInput.addEventListener('input', () => {
            session.findState.replace = replaceInput.value;
        });
        replaceInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                replaceCurrentMatch(session);
            }
        });
        caseBtn.addEventListener('click', () => {
            session.findState.caseSensitive = !session.findState.caseSensitive;
            session.findState.statusText = '';
            refreshFindMatches(session, { scroll: true });
        });
        prevBtn.addEventListener('click', () => stepFindMatch(session, -1));
        nextBtn.addEventListener('click', () => stepFindMatch(session, 1));
        replaceOneBtn.addEventListener('click', () => replaceCurrentMatch(session));
        replaceAllBtn.addEventListener('click', () => replaceAllMatches(session));
        findCloseBtn.addEventListener('click', () => closeFind(session, true));

        // Backdrop click closes only if there are no unsaved changes.
        backdrop.addEventListener('mousedown', event => {
            if (event.target !== backdrop) return;
            if (session.isDirty) {
                modal.classList.remove('sme-warn-unsaved');
                void modal.offsetWidth;
                modal.classList.add('sme-warn-unsaved');
                setTimeout(() => modal.classList.remove('sme-warn-unsaved'), 320);
                return;
            }
            attemptCancel(session, true);
        });

        backdrop.addEventListener('cancel', event => {
            event.preventDefault();
            attemptCancel(session, false);
        });

        return session;
    }

    function updateModeUi(session) {
        const isSource = session.sourceMode;
        session.view.classList.toggle('sme-hidden', isSource);
        session.sourceTextarea.classList.toggle('sme-hidden', !isSource);
        session.modalBody.classList.toggle('sme-source-body', isSource);
        session.sourceToggleBtn.classList.toggle('sme-hidden', Boolean(session.isTextareaSession));
        session.modeTag.textContent = session.isTextareaSession ? 'Editing' : (isSource ? 'Source' : 'Reading');
        session.sourceToggleBtn.classList.toggle('is-active', isSource);
        session.sourceToggleBtn.setAttribute('aria-pressed', String(isSource));
        const label = isSource ? 'Formatted' : 'Source';
        const title = isSource ? 'Switch to formatted reading view' : 'Toggle source text view';
        session.sourceToggleBtn.title = title;
        session.sourceToggleBtn.setAttribute('aria-label', title);
        const labelEl = session.sourceToggleBtn.querySelector('.sme-action-label');
        if (labelEl) labelEl.textContent = label;
    }

    async function toggleSourceMode(session) {
        if (session.closing || session.isTextareaSession) return;

        if (!session.sourceMode) {
            const rawOffsetRatio = getCaretTextOffset(session.view) / Math.max(1, getTextNodeLength(session.view));
            const nextRaw = resolveFormattedRaw(session);
            session.initialRaw = nextRaw;
            session.sourceTextarea.value = nextRaw;
            session.viewDirty = false;
            session.sourceDirty = false;
            session.sourceMode = true;
            updateModeUi(session);

            const targetPos = clamp(Math.round(rawOffsetRatio * nextRaw.length), 0, nextRaw.length);
            session.sourceTextarea.focus({ preventScroll: true });
            session.sourceTextarea.setSelectionRange(targetPos, targetPos);
            refreshFindMatches(session, { scroll: false });
            return;
        }

        const raw = session.sourceTextarea.value;
        const rawOffsetRatio = (session.sourceTextarea.selectionStart ?? raw.length) / Math.max(1, raw.length);
        const hadSourceChanges = session.sourceDirty || raw !== session.initialRaw;

        session.sourceMode = false;
        updateModeUi(session);

        if (hadSourceChanges) {
            const html = await formatSource(raw, session.messageElement);
            if (session.closing || session.sourceMode) return;
            session.suppressStructureObserver = true;
            session.view.innerHTML = html;
            session.suppressStructureObserver = false;
            resetFormattedBaseline(session, raw);
            session.sourceDirty = false;
        }

        const targetOffset = clamp(Math.round(rawOffsetRatio * getTextNodeLength(session.view)), 0, getTextNodeLength(session.view));
        session.view.focus({ preventScroll: true });
        setCaretAtTextOffset(session.view, targetOffset);
        refreshFindMatches(session, { scroll: false });
    }

    function teardownSession(session) {
        session.closing = true;
        session.viewObserver?.disconnect();
        clearHighlights();
        document.body.classList.remove('sme-modal-open');
        session.messageElement?.classList.remove('sme-editing');
        session.backdrop.classList.remove('sme-open');
        if (activeSession === session) activeSession = null;

        try {
            if (session.backdrop.open) session.backdrop.close();
        } catch {
            // Ignore if not a native open dialog.
        }
        session.backdrop.remove();
    }

    function writeTextareaValue(textarea, value) {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(textarea, value);
        else textarea.value = value;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function restoreTextareaFocus(textarea, caretPos) {
        if (!textarea?.isConnected) return;
        try {
            textarea.focus({ preventScroll: true });
            if (typeof caretPos === 'number') {
                const clamped = clamp(caretPos, 0, textarea.value.length);
                textarea.setSelectionRange(clamped, clamped);
            }
        } catch {
            // Ignore focus errors if element cannot be focused.
        }
    }

    function saveAndClose(session) {
        if (session.closing) return;
        const finalRaw = session.sourceMode
            ? session.sourceTextarea.value
            : resolveFormattedRaw(session);

        if (session.isTextareaSession) {
            const target = session.editor;
            const caretPos = session.sourceTextarea.selectionStart ?? finalRaw.length;
            teardownSession(session);
            if (target?.isConnected) {
                writeTextareaValue(target, finalRaw);
                restoreTextareaFocus(target, caretPos);
            }
            return;
        }

        if (session.editor.isConnected) {
            session.editor.value = finalRaw;
        }
        const doneButton = session.messageElement.querySelector('.mes_edit_done');
        teardownSession(session);
        doneButton?.click();
    }

    function attemptCancel(session, skipConfirm = false) {
        if (session.closing) return;
        if (!skipConfirm && session.isDirty) {
            if (!window.confirm('Discard unsaved changes?')) return;
        }
        if (session.isTextareaSession) {
            const target = session.editor;
            teardownSession(session);
            restoreTextareaFocus(target);
            return;
        }
        const cancelButton = session.messageElement.querySelector('.mes_edit_cancel');
        teardownSession(session);
        cancelButton?.click();
    }

    function waitForEditor(messageElement, timeoutMs = 2500) {
        return new Promise(resolve => {
            const existing = messageElement.querySelector(EDITOR_SELECTOR);
            if (existing) return resolve(existing);

            let finished = false;
            let timeoutId;
            const observer = new MutationObserver(() => {
                const editor = messageElement.querySelector(EDITOR_SELECTOR);
                if (editor) finish(editor);
            });
            function finish(editor) {
                if (finished) return;
                finished = true;
                observer.disconnect();
                clearTimeout(timeoutId);
                resolve(editor ?? null);
            }
            observer.observe(messageElement, { childList: true, subtree: true });
            timeoutId = setTimeout(() => finish(messageElement.querySelector(EDITOR_SELECTOR)), timeoutMs);
        });
    }

    async function openReadingWindow(messageElement, event) {
        if (activeSession) return;
        const editButton = messageElement.querySelector('.mes_edit');
        const messageText = messageElement.querySelector('.mes_text');
        if (!editButton || !messageText) return;

        // Capture HTML and live styles (including fonts and Custom CSS) BEFORE ST swaps in the textarea.
        const initialHtml = messageText.innerHTML;
        const clickTextOffset = textOffsetFromClick(messageElement, event);
        const styleMirror = captureStyleMirror(messageText);

        // Mark editing before clicking ST's edit button so the raw inline editor stays hidden.
        messageElement.classList.add('sme-editing');
        editButton.click();

        const editor = await waitForEditor(messageElement);
        if (!editor) {
            messageElement.classList.remove('sme-editing');
            return;
        }

        const session = buildModalSession(messageElement, editor, initialHtml, clickTextOffset, styleMirror);
        activeSession = session;
        document.body.append(session.backdrop);
        document.body.classList.add('sme-modal-open');
        ensureReadableSaveButton(session.saveBtn);

        requestAnimationFrame(() => {
            session.backdrop.classList.add('sme-open');
            session.view.focus({ preventScroll: true });
            const range = setCaretAtTextOffset(session.view, clickTextOffset);
            const rect = range.getBoundingClientRect();
            const bodyRect = session.modalBody.getBoundingClientRect();
            if (rect && rect.height > 0 && (rect.top < bodyRect.top + 48 || rect.bottom > bodyRect.bottom - 48)) {
                session.modalBody.scrollTop += rect.top - (bodyRect.top + bodyRect.height * 0.3);
            }
        });
    }

    function onChatClick(event) {
        if (!(event.target instanceof Element)) return;
        if (activeSession) return;
        const messageElement = event.target.closest('.mes');
        if (!messageElement || !messageElement.closest(CHAT_SELECTOR)) return;
        if (messageElement.querySelector(EDITOR_SELECTOR)) return;

        if (isReasoningArea(event.target, messageElement)) return;
        if (event.target.closest(INTERACTIVE_SELECTOR)) return;
        if (!event.target.closest('.mes_text')) return;

        const selection = window.getSelection?.();
        if (selection && !selection.isCollapsed) return;
        void openReadingWindow(messageElement, event);
    }

    function onDocumentKeydown(event) {
        const session = activeSession;
        if (!session || session.closing) return;

        const mod = event.ctrlKey || event.metaKey;
        if (mod && event.key.toLowerCase() === 'f') {
            event.preventDefault();
            event.stopPropagation();
            openFind(session, 'find');
            return;
        }
        if (mod && event.key.toLowerCase() === 'h') {
            event.preventDefault();
            event.stopPropagation();
            openFind(session, 'replace');
            return;
        }
        if (mod && event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            saveAndClose(session);
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation?.();
            if (session.findOpen && session.findBar.contains(event.target)) {
                closeFind(session, true);
            } else {
                attemptCancel(session, false);
            }
        }
    }

    function getTextareaTitle(textarea) {
        if (!textarea) return 'Text Editor';
        if (textarea.id === 'send_textarea') return 'Compose Message';
        if (textarea.id === 'customCSS') return 'Custom CSS';

        const explicitLabel = textarea.labels?.[0]?.textContent?.trim()
            || (textarea.id ? document.querySelector(`label[for="${CSS.escape(textarea.id)}"]`)?.textContent?.trim() : '');
        if (explicitLabel && explicitLabel.length <= 60) return explicitLabel;

        const ariaLabel = textarea.getAttribute('aria-label')?.trim();
        if (ariaLabel && ariaLabel.length <= 60) return ariaLabel;

        const prevLabel = textarea.previousElementSibling?.matches?.('label, h3, h4, small, .title_restorable')
            ? textarea.previousElementSibling.textContent?.trim()
            : '';
        if (prevLabel && prevLabel.length <= 50) return prevLabel;

        const parentLabel = textarea.parentElement?.querySelector?.(':scope > label, :scope > h3, :scope > h4, :scope > .title_restorable')?.textContent?.trim();
        if (parentLabel && parentLabel.length <= 50) return parentLabel;

        if (textarea.name === 'content') return 'World Info Content';
        if (textarea.closest('#qr--set-qrList, .qr--item') || textarea.matches('.qr--input, .qr--message')) return 'Quick Reply';

        const placeholder = textarea.getAttribute('placeholder')?.trim();
        if (placeholder && placeholder.length <= 40) return placeholder;

        return 'Text Editor';
    }

    function isLargeEditableTextarea(textarea) {
        if (!(textarea instanceof HTMLTextAreaElement)) return false;
        if (!textarea.isConnected || textarea.readOnly || textarea.disabled) return false;
        if (textarea.closest('.sme-backdrop')) return false;
        if (textarea.id === 'send_textarea') return false;
        if (textarea.matches(EDITOR_SELECTOR) && textarea.closest(CHAT_SELECTOR)) return false;
        if (textarea.closest('.CodeMirror, .cm-editor, .ace_editor, .monaco-editor')) return false;
        if (textarea.matches('[name="comment"], [name="key"], [name="keysecondary"], [type="search"], [class*="search" i], [id*="search" i]')) {
            return false;
        }

        const style = getComputedStyle(textarea);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;

        const rect = textarea.getBoundingClientRect();
        if (rect.width < 120 || rect.height < 36) return false;

        if (textarea.matches([
            '#customCSS',
            'textarea[name="content"]',
            '.qr--input',
            '.qr--message',
            '#qr--set-qrList textarea',
            '.world_entry_form textarea[name="content"]',
            '.completion_prompt_manager_popup_entry_form textarea',
            '#description_textarea',
            '#personality_textarea',
            '#scenario_textarea',
            '#firstmessage_textarea',
            '#mes_example_textarea',
            '#creator_notes_textarea',
            '#system_prompt_textarea',
            '#post_history_instructions_textarea',
            '#depth_prompt_prompt',
            '#character_note',
            '#extension_floating_prompt',
            '#persona_description',
        ].join(','))) {
            return true;
        }

        if (textarea.rows >= 3) return true;
        if (rect.height >= 50 && rect.width >= 140) return true;
        if (textarea.value.length >= 120 || textarea.scrollHeight > textarea.clientHeight + 16) return true;

        return false;
    }

    function scrollTextareaOffsetIntoView(textarea, offset) {
        if (textarea.scrollHeight <= textarea.clientHeight + 1 || offset <= 0) return;

        const style = getComputedStyle(textarea);
        const mirror = document.createElement('div');
        mirror.style.position = 'fixed';
        mirror.style.visibility = 'hidden';
        mirror.style.pointerEvents = 'none';
        mirror.style.left = '-9999px';
        mirror.style.top = '0';
        mirror.style.boxSizing = style.boxSizing;
        mirror.style.width = `${textarea.clientWidth}px`;
        mirror.style.padding = style.padding;
        mirror.style.border = style.border;
        mirror.style.font = style.font;
        mirror.style.letterSpacing = style.letterSpacing;
        mirror.style.lineHeight = style.lineHeight;
        mirror.style.whiteSpace = 'pre-wrap';
        mirror.style.wordBreak = 'break-word';
        mirror.style.overflowWrap = 'break-word';
        mirror.textContent = textarea.value.slice(0, offset);

        const marker = document.createElement('span');
        marker.textContent = textarea.value.slice(offset, offset + 1) || ' ';
        mirror.append(marker);
        document.body.append(mirror);

        const markerTop = marker.offsetTop;
        const markerHeight = marker.offsetHeight || 18;
        mirror.remove();

        if (markerTop < textarea.scrollTop + 24 || markerTop + markerHeight > textarea.scrollTop + textarea.clientHeight - 24) {
            textarea.scrollTop = Math.max(0, markerTop - textarea.clientHeight * 0.35);
        }
    }

    function openTextareaWindow(textarea, caretOffset = 0) {
        if (activeSession || !textarea?.isConnected) return;

        const safeOffset = clamp(caretOffset, 0, textarea.value.length);
        const session = buildModalSession(null, textarea, '', safeOffset, {}, { isTextareaSession: true });
        activeSession = session;
        document.body.append(session.backdrop);
        try {
            if (!session.backdrop.open) session.backdrop.showModal();
        } catch {
            // Fallback if showModal is unsupported.
        }
        document.body.classList.add('sme-modal-open');
        ensureReadableSaveButton(session.saveBtn);

        requestAnimationFrame(() => {
            session.backdrop.classList.add('sme-open');
            session.sourceTextarea.focus({ preventScroll: true });
            session.sourceTextarea.setSelectionRange(safeOffset, safeOffset);
            scrollTextareaOffsetIntoView(session.sourceTextarea, safeOffset);
        });
    }

    function onDocumentClick(event) {
        if (activeSession) return;
        if (!(event.target instanceof HTMLTextAreaElement)) return;
        const textarea = event.target;
        if (!isLargeEditableTextarea(textarea)) return;
        if (textarea.selectionStart !== textarea.selectionEnd) return;

        const rect = textarea.getBoundingClientRect();
        if (
            event.clientX - rect.left - textarea.clientLeft > textarea.clientWidth
            || event.clientY - rect.top - textarea.clientTop > textarea.clientHeight
        ) {
            return;
        }
        if (rect.right - event.clientX <= 18 && rect.bottom - event.clientY <= 18) {
            return;
        }

        const caretOffset = textarea.selectionStart ?? 0;
        openTextareaWindow(textarea, caretOffset);
    }

    function makeExpandIconSvg() {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7');
        svg.append(path);
        return svg;
    }

    function ensureSendExpandButton() {
        const sendTextarea = document.querySelector('#send_textarea');
        if (!sendTextarea) return;
        const existing = document.getElementById('sme_send_expand');
        if (existing?.isConnected) return;

        const btn = document.createElement('div');
        btn.id = 'sme_send_expand';
        btn.className = 'sme-send-expand-btn interactable';
        btn.setAttribute('role', 'button');
        btn.tabIndex = 0;
        btn.title = 'Open Expanded Text Editor';
        btn.setAttribute('aria-label', 'Open Expanded Text Editor');
        btn.append(makeExpandIconSvg());

        btn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const target = document.querySelector('#send_textarea');
            if (!target || activeSession) return;
            const caretOffset = target.selectionStart ?? target.value.length;
            openTextareaWindow(target, caretOffset);
        });
        btn.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                btn.click();
            }
        });

        const rightSendForm = document.querySelector('#rightSendForm');
        const sendButton = document.querySelector('#send_but');
        if (rightSendForm) {
            if (sendButton && sendButton.parentElement === rightSendForm) {
                rightSendForm.insertBefore(btn, sendButton);
            } else {
                rightSendForm.prepend(btn);
            }
            return;
        }

        const leftSendForm = document.querySelector('#leftSendForm');
        if (leftSendForm) {
            leftSendForm.append(btn);
            return;
        }

        sendTextarea.insertAdjacentElement('afterend', btn);
    }

    function installSettingsObserver() {
        hideClickToEditSetting();
        ensureSendExpandButton();
        settingsObserver?.disconnect();
        settingsObserver = new MutationObserver(records => {
            let needClickToEditCheck = false;
            let needSendButtonCheck = false;
            for (const record of records) {
                for (const node of record.addedNodes) {
                    if (!(node instanceof Element)) continue;
                    if (node.id === 'click_to_edit' || node.matches?.('label[for="click_to_edit"]') || node.querySelector?.('#click_to_edit')) {
                        needClickToEditCheck = true;
                    }
                    if (node.id === 'send_textarea' || node.id === 'rightSendForm' || node.querySelector?.('#send_textarea, #rightSendForm')) {
                        needSendButtonCheck = true;
                    }
                }
            }
            if (needClickToEditCheck) hideClickToEditSetting();
            if (needSendButtonCheck || !document.getElementById('sme_send_expand')?.isConnected) {
                ensureSendExpandButton();
            }
        });
        if (document.body) settingsObserver.observe(document.body, { childList: true, subtree: true });
    }

    function initialize() {
        if (initialized) return;
        const chatElement = document.querySelector(CHAT_SELECTOR);
        if (!chatElement) {
            setTimeout(initialize, 250);
            return;
        }

        initialized = true;
        installSettingsObserver();
        chatElement.addEventListener('click', onChatClick);
        document.addEventListener('click', onDocumentClick);
        document.addEventListener('keydown', onDocumentKeydown, true);
        log('Ready. Click any message body or large text box to open the editor.');
    }

    function boot() {
        try {
            context = window.SillyTavern?.getContext?.() ?? null;
            initialize();
            const source = context?.eventSource;
            const events = context?.event_types;
            if (source && events?.CHAT_CHANGED) {
                source.on(events.CHAT_CHANGED, () => {
                    if (activeSession) teardownSession(activeSession);
                });
            }
            if (source && events?.APP_READY) source.on(events.APP_READY, initialize);
        } catch (error) {
            console.error(`[${MODULE}] Initialization failed.`, error);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
