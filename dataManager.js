const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');


const DATA_FILE = path.join(app.getPath('userData'), 'gif_data.json');
const BACKUP_DIR = path.join(app.getPath('userData'), 'backups');
const GIFS_DIR = path.join(app.getPath('userData'), 'gifs');
const POSTERS_DIR = path.join(app.getPath('userData'), 'posters');


// Константы системной категории
const SYSTEM_CATEGORY_ID = 'system_gifs';
const SYSTEM_CATEGORY_NAME = '📦 Системные GIF';

// Создаем необходимые директории
if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
if (!fs.existsSync(GIFS_DIR)) fs.mkdirSync(GIFS_DIR, { recursive: true });
if (!fs.existsSync(POSTERS_DIR)) fs.mkdirSync(POSTERS_DIR, { recursive: true });

function getPosterPath(gifId) {
    return path.join(POSTERS_DIR, `${gifId}.png`);
}

/**
 * Генерирует статичный постер (первый кадр GIF) в PNG.
 * Вызывается после saveGif().
 */
async function generatePoster(gifId) {
    const gifPath = getGifPath(gifId);
    const posterPath = getPosterPath(gifId);

    if (!fs.existsSync(gifPath)) return false;
    if (fs.existsSync(posterPath)) return true; // уже есть

    try {
        await sharp(gifPath, { animated: false })
            .png({ compressionLevel: 9 })
            .toFile(posterPath);
        return true;
    } catch (error) {
        console.error(`❌ Ошибка генерации постера для ${gifId}:`, error.message);
        return false;
    }
}

// Функция для получения системной категории
function getSystemCategory() {
    return {
        id: SYSTEM_CATEGORY_ID,
        name: SYSTEM_CATEGORY_NAME,
        key: 'system-gifs',
        color: '#6c5ce7',
        isSystem: true
    };
}

// Функция для проверки, является ли категория системной
function isSystemCategory(categoryId) {
    return categoryId === SYSTEM_CATEGORY_ID;
}

function exportWithFiles(data, targetDir) {
    try {
        // Копируем все GIF файлы
        const gifFiles = fs.readdirSync(GIFS_DIR);
        gifFiles.forEach(file => {
            if (file.endsWith('.gif')) {
                fs.copyFileSync(
                    path.join(GIFS_DIR, file),
                    path.join(targetDir, file)
                );
            }
        });

        // Сохраняем данные
        fs.writeFileSync(
            path.join(targetDir, 'data.json'),
            JSON.stringify(data, null, 2)
        );

        return true;
    } catch (error) {
        console.error('Error exporting with files:', error);
        return false;
    }
}

function mergeData(newData) {
    const currentData = loadData();
    
    // Фильтруем системную категорию из импортируемых данных
    const filteredNewCategories = newData.categories.filter(c => !c.isSystem && c.id !== SYSTEM_CATEGORY_ID);
    const filteredNewItems = {};
    for (const [catId, items] of Object.entries(newData.itemsData)) {
        if (catId !== SYSTEM_CATEGORY_ID) {
            filteredNewItems[catId] = items;
        }
    }
    
    // Собираем все существующие GIF ID из текущих данных
    const existingGifIds = new Set();
    for (const items of Object.values(currentData.itemsData)) {
        items.forEach(item => existingGifIds.add(item.gifId));
    }

    // Создаем карту категорий для быстрого доступа к названиям
    const categoryMap = {};
    filteredNewCategories.forEach(cat => {
        categoryMap[cat.id] = cat.name;
    });

    // Объединяем категории (с проверкой дубликатов по ID)
    const mergedCategories = [...currentData.categories];
    filteredNewCategories.forEach(newCat => {
        const exists = mergedCategories.some(cat => cat.id === newCat.id);
        if (!exists) {
            mergedCategories.push(newCat);
        } else {
            console.warn(`Категория с ID ${newCat.id} уже существует, пропускаем`);
        }
    });

    // Объединяем itemsData с проверкой дубликатов GIF
    const mergedItemsData = { ...currentData.itemsData };
    const newItems = [];
    
    for (const [catId, items] of Object.entries(filteredNewItems)) {
        if (!mergedItemsData[catId]) {
            mergedItemsData[catId] = [];
        }

        const existingGifsInCategory = new Set(mergedItemsData[catId].map(item => item.gifId));
        const newItemsInCategory = items.filter(item => !existingGifsInCategory.has(item.gifId));

        if (newItemsInCategory.length > 0) {
            newItemsInCategory.forEach(item => {
                if (!existingGifIds.has(item.gifId)) {
                    newItems.push({
                        categoryId: catId,
                        categoryName: categoryMap[catId] || 'Неизвестная категория',
                        code: item.code,
                        gifId: item.gifId
                    });
                    console.log('Новый элемент для уведомления:', {
                        categoryId: catId,
                        categoryName: categoryMap[catId],
                        code: item.code,
                        gifId: item.gifId
                    });
                }
            });
            
            mergedItemsData[catId] = [...mergedItemsData[catId], ...newItemsInCategory];
        } else {
            console.warn(`Все элементы категории ${catId} уже существуют, пропускаем`);
        }
    }

    return {
        categories: mergedCategories,
        itemsData: mergedItemsData,
        gifs: { ...currentData.gifs, ...newData.gifs },
        newItems: newItems
    };
}

function exportSelectedData(data, selectedCategoryIds, targetDir) {
    try {
        // Фильтруем данные
        const exportData = {
            categories: data.categories.filter(cat => selectedCategoryIds.includes(cat.id)),
            itemsData: {},
            gifs: {}
        };

        // Собираем все GIF ID из выбранных категорий
        const gifIds = new Set();
        selectedCategoryIds.forEach(catId => {
            if (data.itemsData[catId]) {
                exportData.itemsData[catId] = data.itemsData[catId];
                data.itemsData[catId].forEach(item => {
                    gifIds.add(item.gifId);
                });
            }
        });

        // Копируем только нужные GIF файлы
        gifIds.forEach(gifId => {
            const srcPath = getGifPath(gifId);
            if (fs.existsSync(srcPath)) {
                fs.copyFileSync(
                    srcPath,
                    path.join(targetDir, `${gifId}.gif`)
                );
            }
        });

        // Сохраняем данные
        fs.writeFileSync(
            path.join(targetDir, 'data.json'),
            JSON.stringify(exportData, null, 2)
        );

        return true;
    } catch (error) {
        console.error('Error exporting selected data:', error);
        return false;
    }
}

function validateImportedData(data) {
    if (!data) return false;

    // Проверяем базовую структуру
    const isValid =
        Array.isArray(data.categories) &&
        typeof data.itemsData === 'object' &&
        (!data.gifs || typeof data.gifs === 'object');

    if (!isValid) return false;

    // Проверяем каждую категорию
    for (const category of data.categories) {
        if (!category.id || !category.name || !category.key || !category.color) {
            return false;
        }
    }

    // Проверяем itemsData
    for (const [categoryId, items] of Object.entries(data.itemsData)) {
        if (!Array.isArray(items)) return false;
        for (const item of items) {
            if (!item.code || !item.gifId) return false;
        }
    }

    return true;
}

async function importWithFiles(sourceDir) {
    try {
        // 1. Проверяем наличие файла данных
        const dataPath = path.join(sourceDir, 'data.json');
        if (!fs.existsSync(dataPath)) {
            throw new Error('Файл data.json не найден в импортируемом архиве');
        }

        // 2. Читаем и парсим данные
        const rawData = fs.readFileSync(dataPath, 'utf-8');
        const importedData = JSON.parse(rawData);

        // 3. Валидация структуры данных
        if (!validateImportedData(importedData)) {
            throw new Error('Некорректный формат данных в файле data.json');
        }

        // 4. Копируем GIF файлы
        const gifFiles = fs.readdirSync(sourceDir).filter(file => file.endsWith('.gif'));
        for (const file of gifFiles) {
            const gifId = path.basename(file, '.gif');
            const destPath = getGifPath(gifId);
            fs.copyFileSync(path.join(sourceDir, file), destPath);
        }

        return importedData;
    } catch (error) {
        console.error('Error importing with files:', error);
        throw error;
    }
}

function saveData(data) {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('Error saving data:', error);
        return false;
    }
}

function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const rawData = fs.readFileSync(DATA_FILE, 'utf-8');
            const data = JSON.parse(rawData);
            
            // Проверяем наличие системной категории
            const hasSystemCat = data.categories.some(c => c.id === SYSTEM_CATEGORY_ID);
            if (!hasSystemCat) {
                // Добавляем системную категорию в начало
                data.categories.unshift(getSystemCategory());
                if (!data.itemsData[SYSTEM_CATEGORY_ID]) {
                    data.itemsData[SYSTEM_CATEGORY_ID] = [];
                }
                // Сохраняем изменения
                saveData(data);
            }
            
            return data;
        }
    } catch (error) {
        console.error('Error loading data:', error);
    }
    
    // Если файла нет, создаем с системной категорией
    const defaultData = {
        categories: [getSystemCategory()],
        itemsData: { [SYSTEM_CATEGORY_ID]: [] },
        gifs: {}
    };
    saveData(defaultData);
    return defaultData;
}

function createBackup() {
    try {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupFile = path.join(BACKUP_DIR, `backup_${timestamp}.json`);
        const data = loadData();
        fs.writeFileSync(backupFile, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('Error creating backup:', error);
        return false;
    }
}

function getGifPath(gifId) {
    return path.join(GIFS_DIR, `${gifId}.gif`);
}

function saveGif(gifId, url) {
    return new Promise((resolve) => {
        const gifPath = getGifPath(gifId);
        console.log(`💾 Сохранение GIF: ${gifId} -> ${gifPath}`);

        const finish = async (ok) => {
            if (ok) {
                await generatePoster(gifId); // постор сразу
            }
            resolve(ok);
        };

        if (url.startsWith('http')) {
            const axios = require('axios');
            axios.get(url, { responseType: 'arraybuffer' })
                .then(response => {
                    fs.writeFileSync(gifPath, response.data);
                    console.log(`✅ GIF сохранен: ${gifId}`);
                    finish(true);
                })
                .catch(error => {
                    console.error(`❌ Error downloading GIF ${gifId}:`, error.message);
                    finish(false);
                });
        } else if (url.startsWith('file://')) {
            const sourcePath = url.substring(7);
            fs.copyFileSync(sourcePath, gifPath);
            finish(true);
        } else {
            console.error(`❌ Неизвестный URL: ${url}`);
            finish(false);
        }
    });
}

// deleteGif — удаляем и постер
function deleteGif(gifId) {
    try {
        const gifPath = getGifPath(gifId);
        if (fs.existsSync(gifPath)) fs.unlinkSync(gifPath);

        const posterPath = getPosterPath(gifId);
        if (fs.existsSync(posterPath)) fs.unlinkSync(posterPath);

        return true;
    } catch (error) {
        console.error('Error deleting GIF:', error);
        return false;
    }
}

// Функция для удаления категории
function deleteCategory(categoryId) {
    if (isSystemCategory(categoryId)) {
        throw new Error('Системную категорию нельзя удалить');
    }
    
    try {
        const data = loadData();
        data.categories = data.categories.filter(c => c.id !== categoryId);
        delete data.itemsData[categoryId];
        saveData(data);
        return true;
    } catch (error) {
        console.error('Error deleting category:', error);
        return false;
    }
}

// Вспомогательные функции для проверки прав
function getUserCategories(data) {
    return data.categories.filter(c => !c.isSystem && c.id !== SYSTEM_CATEGORY_ID);
}

function canEditCategory(categoryId) {
    return !isSystemCategory(categoryId);
}

function canDeleteItem(categoryId) {
    return !isSystemCategory(categoryId);
}

function canMoveItem(categoryId) {
    return !isSystemCategory(categoryId);
}

module.exports = {
    saveData,
    loadData,
    createBackup,
    getGifPath,
    saveGif,
    deleteGif,
    exportWithFiles,
    importWithFiles,
    mergeData,
    exportSelectedData,
    getPosterPath,
    generatePoster,
    // Новые функции
    getSystemCategory,
    isSystemCategory,
    deleteCategory,
    getUserCategories,
    canEditCategory,
    canDeleteItem,
    canMoveItem,
    SYSTEM_CATEGORY_ID
};