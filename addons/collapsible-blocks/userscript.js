export default async function ({ addon, console, msg }) {
    const ScratchBlocks = await addon.tab.traps.getBlockly();
    const workspace = addon.tab.traps.getWorkspace();

    const debugHide = false;


    // --- ライブラリ ---
    function isRootBlock(block) {
        return block.previousConnection === null || !block.previousConnection?.isConnected();
    }


    const hiddenBlocks = new WeakSet();
    const collapsedRoots = new Set();

    let allowInternal = false; // 隠しブロックのコネクト拒否を無効にするか

    const checker = workspace.connectionChecker;
    const origCanConnect = checker.canConnect.bind(checker);
    checker.canConnect = function (a, b, isDragging, opt_distance) {
        if (allowInternal) return origCanConnect(a, b, isDragging, opt_distance);

        const blockA = a?.getSourceBlock?.();
        const blockB = b?.getSourceBlock?.();
        if (blockA && hiddenBlocks.has(blockA)) return false;
        if (blockB && hiddenBlocks.has(blockB)) return false;
        return origCanConnect(a, b, isDragging, opt_distance);
    };

    function getInputDescendants(block) {
        const result = [block];
        for (const input of block.inputList) {
            const child = input.connection?.targetBlock();
            if (child) result.push(...getInputDescendants(child));
        }
        return result;
    }

    function hideBlock(block, half) {
        // 自身の見た目（pathとfield）だけ隠す
        const svg = block.getSvgRoot();
        svg.querySelectorAll(
            ":scope > .blocklyPath, " +
            ":scope > .blocklyPathLight, " +
            ":scope > .blocklyPathDark"
        ).forEach((el) => {
            if (!(debugHide || half)) {
                el.style.visibility = "hidden"
            } else {
                el.style.opacity = "50%";
            }
        });
        for (const input of block.inputList) {
            for (const field of input.fieldRow) {
                if (debugHide || half) {
                    field.getSvgRoot()?.style.setProperty("opacity", "50%");
                } else {
                    field.getSvgRoot()?.style.setProperty("visibility", "hidden");
                }
            }
        }

        // 内側ブロックは丸ごと隠す（next は触らない）
        for (const input of block.inputList) {
            const child = input.connection?.targetBlock();
            if ((debugHide || half) && child) {
                child.getSvgRoot().style.opacity = "50%";
            } else {
                if (child) child.getSvgRoot().style.visibility = "hidden";
            }
        }

        // 接続候補から除外（自身 + 内側のみ）
        for (const b of getInputDescendants(block)) {
            hiddenBlocks.add(b);
        }
    }

    function showBlock(block, half) {
        const svg = block.getSvgRoot();
        svg.querySelectorAll(":scope > *").forEach(el => {
            if (!(debugHide || half)) {
                if (el.style && el.style.visibility === "hidden") el.style.visibility = "";
            } else {
                if (el.style && el.style.opacity === "0.5") el.style.opacity = "100%";
            }
        });
        for (const input of block.inputList) {
            for (const field of input.fieldRow) {
                const fsvg = field.getSvgRoot();
                if (!(debugHide || half)) {
                    if (fsvg) fsvg.style.visibility = "";
                } else {
                    if (fsvg) fsvg.style.opacity = "100%";
                }
            }
            const child = input.connection?.targetBlock();
            if (!(debugHide || half)) {
                if (child) child.getSvgRoot().style.visibility = "";
            } else {
                if (child) child.getSvgRoot().style.opacity = "100%";
            }
        }
        for (const b of getInputDescendants(block)) {
            hiddenBlocks.delete(b);
        }
    }

    /**
     * 指定されたルートブロックの下のブロックを折りたたみます。
     * @param {ScratchBlocks.Block} root 
     */
    function collapseBlock(root) {
        const nextBlocks = [];
        let currentBlock = root.getNextBlock();
        while (currentBlock) {
            nextBlocks.push(currentBlock);
            currentBlock = currentBlock.getNextBlock();
        }
        if (nextBlocks.length != 0) {
            hideBlock(nextBlocks.shift(), true);
            for (let block of nextBlocks) {
                hideBlock(block);
            }
        }

        collapsedRoots.add(root.id);
    }

    /**
     * 指定されたルートブロックの下のブロックの折りたたみを解除します。
     * @param {ScratchBlocks.Block} root
     */
    function uncollapseBlock(root) {
        const nextBlocks = [];
        let currentBlock = root.getNextBlock();
        while (currentBlock) {
            nextBlocks.push(currentBlock);
            currentBlock = currentBlock.getNextBlock();
        }
        if (nextBlocks.length != 0) {
            showBlock(nextBlocks.shift(), true);
            for (let block of nextBlocks) {
                showBlock(block);
            }
        }

        collapsedRoots.delete(root.id);
    }

    function uncollapseAllBlocks() {
        for (let rootId of collapsedRoots) {
            const root = workspace.getBlockById(rootId);
            if (root) {
                uncollapseBlock(root);
            }
        }
    }

    addon.tab.createBlockContextMenu(
        (items, block) => {
            // 条件に合うブロックだけ項目を追加
            if (!addon.self.disabled && isRootBlock(block)) {
                let text;
                let callback;
                if (collapsedRoots.has(block.id)) {
                    text = msg("uncollapse");
                    callback = uncollapseBlock;
                } else {
                    text = msg("collapse");
                    callback = collapseBlock;
                }
                items.push({
                    enabled: true,
                    text: text,
                    callback: () => callback(block),
                });
            }
            return items;  // 必ず返す
        },
        { blocks: true }
    );

    addon.self.addEventListener("disabled", () => {
        uncollapseAllBlocks();
    });
}