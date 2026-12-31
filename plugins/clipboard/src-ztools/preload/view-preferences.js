const STORAGE_KEY = 'clipboard-view-preferences';

function validPercent(value) {
    return Number.isFinite(value) && value >= 30 && value <= 65;
}

function createViewPreferences(storage) {
    function read() {
        const stored = storage.getItem(STORAGE_KEY);
        return {
            layout: stored?.layout === 'split' ? 'split' : 'compact',
            hoverPreview: stored?.hoverPreview === true,
            splitPercent: validPercent(stored?.splitPercent) ? stored.splitPercent : 40
        };
    }

    function save(layout, hoverPreview = read().hoverPreview, splitPercent = read().splitPercent) {
        if (layout !== 'compact' && layout !== 'split') {
            throw new TypeError('无效的剪贴板布局');
        }
        if (typeof hoverPreview !== 'boolean') throw new TypeError('无效的悬停预览设置');
        if (!validPercent(splitPercent)) throw new TypeError('无效的分栏比例');
        const next = { layout, hoverPreview, splitPercent };
        const result = storage.setItem(STORAGE_KEY, next);
        if (result === false || result?.ok === false || result?.error) {
            throw new Error('剪贴板布局保存失败');
        }
        return next;
    }

    return { read, save };
}

module.exports = { createViewPreferences };
