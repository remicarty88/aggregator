class AggregatorHub {
    constructor() {
        this.transactions = JSON.parse(localStorage.getItem('neon_tx')) || [];
        this.transactionIds = new Set(this.transactions.map(t => t.id));
        
        this.init();
    }

    init() {
        this.rawInput = document.getElementById('raw-input');
        this.parseBtn = document.getElementById('parse-btn');
        this.txList = document.getElementById('transactions-list');
        this.totalAmountEl = document.getElementById('total-amount');
        this.txCountEl = document.getElementById('tx-count');
        this.clearBtn = document.getElementById('clear-btn');
        this.emptyState = document.getElementById('empty-state');

        // TG Integration
        this.tgTokenInput = document.getElementById('tg-token');
        this.tgTokenInput.value = '8662098924:AAFpHW2O7nlLWx6WzVI1euFN6bvWV-bZyB4';
        this.tgStartBtn = document.getElementById('tg-start-btn');
        this.tgStopBtn = document.getElementById('tg-stop-btn');
        this.tgStatus = document.getElementById('tg-status');
        this.isPolling = false;
        this.lastUpdateId = 0;

        this.tgStartBtn.addEventListener('click', () => this.startTelegramPolling());
        this.tgStopBtn.addEventListener('click', () => this.stopTelegramPolling());

        this.statsEls = {
            'payme': document.getElementById('payme-sum'),
            'click': document.getElementById('click-sum'),
            'uzum': document.getElementById('uzum-sum'),
            'rahmat': document.getElementById('rahmat-sum')
        };

        this.parseBtn.addEventListener('click', () => this.handleInput());
        this.clearBtn.addEventListener('click', () => this.clearAll());
        
        // Hide preloader
        window.addEventListener('load', () => {
            setTimeout(() => {
                const preloader = document.getElementById('preloader');
                preloader.classList.add('loaded');
            }, 2000); // Даем время анимации полосы загрузки
        });

        this.updateUI();
    }

    showToast(message, isError = false) {
        const toast = document.getElementById('toast');
        const msg = document.getElementById('toast-msg');
        msg.textContent = message;
        msg.className = isError ? 'text-red-500 font-bold' : 'text-green-600 font-bold';
        toast.classList.remove('translate-y-20');
        setTimeout(() => toast.classList.add('translate-y-20'), 3000);
    }

    formatMoney(amount) {
        return new Intl.NumberFormat('ru-RU').format(amount) + ' сум';
    }

    cleanAmount(amountStr) {
        if (!amountStr) return 0;
        
        // 1. Убираем "сум" и все пробелы
        let clean = amountStr.toString().toLowerCase()
            .replace(/сум/g, '')
            .replace(/\s/g, '');
        
        // 2. В узбекских чеках разделитель тысяч часто запятая или пробел, а точка - копейки.
        // Если есть И запятая И точка (167,000.00), то запятая - это разделитель тысяч.
        // Если есть только запятая (167,000,00), то последняя запятая - копейки.
        
        // Проверяем наличие копеек (всегда 2 знака после разделителя)
        if (clean.length > 3) {
            const lastThree = clean.slice(-3);
            if (lastThree.startsWith('.') || lastThree.startsWith(',')) {
                // Убираем все разделители КРОМЕ последнего (копеек)
                const separator = lastThree[0];
                const parts = clean.split(separator);
                const kopeyki = parts.pop();
                const mainPart = parts.join('').replace(/[^0-9]/g, '');
                clean = mainPart + '.' + kopeyki;
            } else {
                // Копеек нет, убираем вообще все не-цифры
                clean = clean.replace(/[^0-9]/g, '');
            }
        } else {
            clean = clean.replace(/[^0-9]/g, '');
        }
        
        const value = parseFloat(clean);
        return isNaN(value) ? 0 : value;
    }

    parsePayme(text) {
        // Очищаем текст от лишних пробелов для более точного поиска
        const cleanText = text.replace(/\s+/g, ' ');

        // Проверка на агрегатора или специфичные маркеры Payme
        if (!/payme/i.test(cleanText) && !/FOOD TALK/i.test(cleanText) && !/📍/i.test(cleanText)) return null;
        if (cleanText.includes('❌')) return null;

        // Паттерн для ID: ищем 🆔 или ID или длинный хеш/число
        // Payme часто использует хеш в ID: 69eca8d874b53cf27c2fad9b
        const idMatch = cleanText.match(/(?:🆔|ID:?)\s*([a-z0-9]+)/i) || cleanText.match(/([a-f0-9]{24})/i);
        
        // Паттерн для суммы: ищем число перед "сум"
        // Учитываем форматы: 960 000,00 или 960000
        const amountMatch = cleanText.match(/🇺🇿\s*([\d\s,.]+)\s*сум/i) || cleanText.match(/([\d\s,.]+)\s*сум/i);
        
        // Паттерн для времени: ищем время (HH:mm:ss)
        const timeMatch = cleanText.match(/(\d{2}:\d{2}:\d{2})/);

        if (!idMatch || !amountMatch) return null;

        const amount = this.cleanAmount(amountMatch[1]);
        if (amount === 0) return null;

        return {
            id: idMatch[1].trim(),
            aggregator: 'payme',
            amount: amount,
            time: timeMatch ? timeMatch[1].trim() : 'N/A',
            status: 'success'
        };
    }

    parseClick(text) {
        // Очищаем текст от лишних пробелов для более точного поиска
        const cleanText = text.replace(/\s+/g, ' ');
        
        // Проверка на агрегатора (любой регистр)
        if (!/click/i.test(cleanText) && !/neon/i.test(cleanText)) return null;
        if (cleanText.includes('❌')) return null;

        // Паттерн для ID: ищем 🆔 или ID или просто длинное число после символа ID
        const idMatch = cleanText.match(/(?:🆔|ID:?)\s*(\d+)/i) || cleanText.match(/(\d{10})/);
        
        // Паттерн для суммы: ищем число перед "сум" или после флага/эмодзи
        // Учитываем форматы: 22,000.00 или 22 000 или 22000
        const amountMatch = cleanText.match(/([\d\s,.]+)\s*сум/i);
        
        // Паттерн для времени: ищем время (HH:mm:ss)
        const timeMatch = cleanText.match(/(\d{2}:\d{2}:\d{2})/);

        if (!idMatch || !amountMatch) return null;

        const amount = this.cleanAmount(amountMatch[1]);
        if (amount === 0) return null;

        return {
            id: idMatch[1].trim(),
            aggregator: 'click',
            amount: amount,
            time: timeMatch ? timeMatch[1].trim() : 'N/A',
            status: 'success'
        };
    }

    parseUzum(text) {
        const cleanText = text.replace(/\s+/g, ' ');
        if (!/uzum/i.test(cleanText) && !/Успешно/i.test(cleanText)) return null;
        if (cleanText.includes('❌')) return null;

        const idMatch = cleanText.match(/(?:№ транзакции:|🆔|ID:?)\s*(\d+)/i) || cleanText.match(/(\d{9,10})/);
        const amountMatch = cleanText.match(/(?:Сумма:|💰)\s*([\d\s,.]+)/i);
        const timeMatch = cleanText.match(/(\d{2}:\d{2}:\d{2})/);

        if (!idMatch || !amountMatch) return null;

        const amount = this.cleanAmount(amountMatch[1]);
        if (amount === 0) return null;

        return {
            id: idMatch[1].trim(),
            aggregator: 'uzum',
            amount: amount,
            time: timeMatch ? timeMatch[1].trim() : 'N/A',
            status: 'success'
        };
    }

    parseRahmat(text) {
        const cleanText = text.replace(/\s+/g, ' ');
        if (!/rahmat|rhmt/i.test(cleanText) && !/ID:/i.test(cleanText)) return null;
        if (cleanText.includes('❌') || /failed|ошибка/i.test(cleanText)) return null;

        const idMatch = cleanText.match(/(?:ID:|🆔)\s*(\d+)/i);
        const amountMatch = cleanText.match(/(?:Сумма:|💰)\s*([\d\s,.]+)/i);
        const timeMatch = cleanText.match(/(\d{2}:\d{2}:\d{2})/);

        if (!idMatch || !amountMatch) return null;

        const amount = this.cleanAmount(amountMatch[1]);
        if (amount === 0) return null;

        return {
            id: idMatch[1].trim(),
            aggregator: 'rahmat',
            amount: amount,
            time: timeMatch ? timeMatch[1].trim() : 'N/A',
            status: 'success'
        };
    }

    handleInput() {
        const text = this.rawInput.value.trim();
        if (!text) return;

        let tx = this.parsePayme(text) || 
                 this.parseClick(text) || 
                 this.parseUzum(text) || 
                 this.parseRahmat(text);

        if (!tx) {
            this.showToast('Чек не распознан или содержит ❌', true);
            return;
        }

        if (this.transactionIds.has(tx.id)) {
            this.showToast('Этот чек уже добавлен!', true);
            return;
        }

        this.transactions.unshift(tx);
        this.transactionIds.add(tx.id);
        this.save();
        this.updateUI();
        this.rawInput.value = '';
        this.showToast('Чек успешно добавлен');
    }

    async startTelegramPolling() {
        const token = this.tgTokenInput.value.trim();
        if (!token) {
            this.showToast('Введите токен бота', true);
            return;
        }

        this.isPolling = true;
        this.tgStartBtn.classList.add('hidden');
        this.tgStopBtn.classList.remove('hidden');
        this.tgStatus.textContent = 'Статус: Активен';
        this.tgStatus.classList.replace('text-slate-400', 'text-green-500');
        
        this.pollTelegram(token);
    }

    stopTelegramPolling() {
        this.isPolling = false;
        this.tgStartBtn.classList.remove('hidden');
        this.tgStopBtn.classList.add('hidden');
        this.tgStatus.textContent = 'Статус: Выключен';
        this.tgStatus.classList.replace('text-green-500', 'text-slate-400');
    }

    async pollTelegram(token) {
        while (this.isPolling) {
            try {
                const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates?offset=${this.lastUpdateId + 1}&timeout=30&limit=100`);
                const data = await response.json();

                if (data.ok && data.result.length > 0) {
                    for (const update of data.result) {
                        this.lastUpdateId = update.update_id;
                        
                        // Пытаемся достать текст из любого возможного поля сообщения
                        let text = '';
                        if (update.message) {
                            text = update.message.text || update.message.caption || '';
                        } else if (update.channel_post) {
                            text = update.channel_post.text || update.channel_post.caption || '';
                        }
                        
                        if (text) {
                            this.processText(text);
                        }
                    }
                }
            } catch (error) {
                console.error('TG Poll Error:', error);
                await new Promise(resolve => setTimeout(resolve, 5000));
            }
            await new Promise(resolve => setTimeout(resolve, 300)); // Еще быстрее опрос
        }
    }

    processText(text) {
        // Разбиваем текст на отдельные строки, чтобы найти все чеки в одном сообщении
        const lines = text.split('\n');
        
        let tx = this.parsePayme(text) || 
                 this.parseClick(text) || 
                 this.parseUzum(text) || 
                 this.parseRahmat(text);

        if (tx) {
            if (!this.transactionIds.has(tx.id)) {
                this.transactions.unshift(tx);
                this.transactionIds.add(tx.id);
                this.save();
                this.updateUI();
                this.showToast(`✅ Добавлено: ${this.formatMoney(tx.amount)}`);
            }
        }
    }

    save() {
        localStorage.setItem('neon_tx', JSON.stringify(this.transactions));
    }

    clearAll() {
        if (confirm('Вы уверены, что хотите очистить все данные?')) {
            this.transactions = [];
            this.transactionIds.clear();
            this.save();
            this.updateUI();
        }
    }

    updateUI() {
        // Update stats
        const sums = { payme: 0, click: 0, uzum: 0, rahmat: 0 };
        let total = 0;

        this.txList.innerHTML = '';
        
        if (this.transactions.length === 0) {
            this.emptyState.style.display = 'flex';
        } else {
            this.emptyState.style.display = 'none';
            this.transactions.forEach(tx => {
                sums[tx.aggregator] += tx.amount;
                total += tx.amount;
                this.renderTransaction(tx);
            });
        }

        // Update display elements
        this.totalAmountEl.textContent = this.formatMoney(total);
        this.txCountEl.textContent = `${this.transactions.length} чеков`;

        Object.keys(sums).forEach(key => {
            this.statsEls[key].textContent = this.formatMoney(sums[key]);
        });
    }

    renderTransaction(tx) {
        const div = document.createElement('div');
        div.className = 'tx-card glass p-4 rounded-2xl border border-white shadow-sm flex items-center justify-between hover:scale-[1.01] transition-all duration-300';
        
        const colors = {
            payme: 'text-blue-500 bg-blue-50',
            click: 'text-indigo-600 bg-indigo-50',
            uzum: 'text-purple-600 bg-purple-50',
            rahmat: 'text-red-500 bg-red-50'
        };

        const icons = {
            payme: 'P',
            click: 'C',
            uzum: 'U',
            rahmat: 'R'
        };

        div.innerHTML = `
            <div class="flex items-center gap-4">
                <div class="w-10 h-10 rounded-xl ${colors[tx.aggregator]} flex items-center justify-center shadow-inner font-black">
                    ${icons[tx.aggregator]}
                </div>
                <div>
                    <p class="font-bold text-slate-700">${this.formatMoney(tx.amount)}</p>
                    <p class="text-[10px] text-slate-400 font-medium uppercase tracking-tighter">ID: ${tx.id} • ${tx.time}</p>
                </div>
            </div>
            <div class="flex items-center gap-2">
                <span class="bg-green-100 text-green-600 px-2 py-0.5 rounded-lg text-[10px] font-bold">ОПЛАЧЕНО</span>
            </div>
        `;
        this.txList.appendChild(div);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.hub = new AggregatorHub();
});
