import { getVariableUsesById } from "../../libraries/common/cs/devtools-utils.js";

export default async function ({ addon, console }) {
    const ScratchBlocks = await addon.tab.traps.getBlockly();
    const workspace = addon.tab.traps.getWorkspace();

    const debugHide = false;

    const enabledFollowBlocks = new Map(); // 移動主id: 自身id
    let isDragging = false;


    function error(message) {
        console.error(message);
        throw new Error("run stop by: " + message + ": in event-detect");
    }


    function hideField(field) {
        field._origGetSize = field.getSize.bind(field);
        field.getSize = () => ({ width: 0, height: 0 });
        const svg = field.getSvgRoot();
        if (!debugHide) {
            if (svg) svg.style.display = "none";
        } else {
            if (svg) svg.style.opacity = "50%";
        }
        field.sourceBlock_.queueRender();
    }

    /*
    function getInputDescendants(block) {
        // 自身 + input経由でぶら下がるブロックを再帰収集（next は辿らない）
        const result = [block];
        for (const input of block.inputList) {
            const child = input.connection?.targetBlock();
            if (child) result.push(...getInputDescendants(child));
        }
        return result;
    }*/

    /*
    const hiddenConnections = new WeakSet();

    function setConnectionTracked(connection, tracked) {
        const db = workspace.connectionDBList?.[connection.type]
                ?? workspace.connectionDBList_?.[connection.type];
        if (!db) return;

        const y = connection.y_ ?? connection.y;
        if (y === undefined) error("Connection has no y coordinate");

        if (tracked && hiddenConnections.has(connection)) {
            db.addConnection(connection, y);
            hiddenConnections.delete(connection);
        } else if (!tracked && !hiddenConnections.has(connection)) {
            try {
                db.removeConnection(connection, y);
                hiddenConnections.add(connection);
                console.log("hide: " + connection.toString());
            } catch (e) {
                // 元々DBに無かった（shadowなど）→ 追跡しないだけでOK
            }
        }
    }*/
    
    const hiddenBlocks = new WeakSet();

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

    function internalRun(func) {
        allowInternal = true;
        func();
        allowInternal = false;
    }

    function getInputDescendants(block) {
        const result = [block];
        for (const input of block.inputList) {
            const child = input.connection?.targetBlock();
            if (child) result.push(...getInputDescendants(child));
        }
        return result;
    }

    function hideBlock(block) {
        // 自身の見た目（pathとfield）だけ隠す
        const svg = block.getSvgRoot();
        svg.querySelectorAll(
            ":scope > .blocklyPath, " +
            ":scope > .blocklyPathLight, " +
            ":scope > .blocklyPathDark"
        ).forEach((el) => {
            if (!debugHide) {
                el.style.visibility = "hidden"
            } else {
                el.style.opacity = "50%";
            }
        });
        for (const input of block.inputList) {
            for (const field of input.fieldRow) {
                if (debugHide) {
                    field.getSvgRoot()?.style.setProperty("opacity", "50%");
                } else {
                    field.getSvgRoot()?.style.setProperty("visibility", "hidden");
                }
            }
        }

        // 内側ブロックは丸ごと隠す（next は触らない）
        for (const input of block.inputList) {
            const child = input.connection?.targetBlock();
            if (debugHide && child) {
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

    function showBlock(block) {
        const svg = block.getSvgRoot();
        svg.querySelectorAll(":scope > *").forEach(el => {
            if (!debugHide) {
                if (el.style && el.style.visibility === "hidden") el.style.visibility = "";
            } else {
                if (el.style && el.style.opacity === "50%") el.style.opacity = "100%";
            }
        });
        for (const input of block.inputList) {
            for (const field of input.fieldRow) {
                const fsvg = field.getSvgRoot();
                if (!debugHide) {
                    if (fsvg) fsvg.style.visibility = "";
                } else {
                    if (fsvg) fsvg.style.opacity = "100%";
                }
            }
            const child = input.connection?.targetBlock();
            if (!debugHide) {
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
     * Create a new tracking pair. / 新たに追従ペアを作成します。
     * @param {ScratchBlocks.Block} target 
     * @param {ScratchBlocks.Block} hidden 
     */
    function addPairBlock(target, hidden) {
        enabledFollowBlocks.set(target.id, hidden.id);
    }

    /**
     * Set the specified block as a “Back()” virtual block. / 指定したブロックを「戻る()」仮想ブロックにします。
     * @param {ScratchBlocks.Block} block 
     */
    function patchReturnBlock(block) {
        block.setStyle("more");

        // Patch the child's shadow as well / 子shadowも染める
        for (const input of block.inputList) {
            const target = input.connection?.targetBlock();
            if (target && target.isShadow()) {
                target.setStyle("more");
                // target.queueRender();
            }
        }

        let text = "戻る"; // This feature works only with Japanese.
        for (const input of block.inputList) {
            for (const field of input.fieldRow) {
                if (field instanceof ScratchBlocks.FieldLabel) {
                    field.setValue(text); // First time: "戻る", Second time: ""
                    text = "";
                }
                if (field instanceof ScratchBlocks.FieldVariable) {
                    const svg = field.getSvgRoot();
                    if (svg) {
                        if (!debugHide) {
                            svg.style.display = "none";
                        } else {
                            svg.style.opacity = "50%";
                        }
                        hideField(field);
                    }
                }
            }
        }
    }

    /**
     * Set the specified block as a "Call" virtual reporter. / 指定されたブロックを仮想呼び出しレポーターにします。
     * @param {ScratchBlocks.Block} block 
     */
    function patchCallBlock(block) {
        block.setStyle("more");


        // スタックを遡って最初に previous を持つブロックを探す
        let p = block.getParent();
        while (p && !p.previousConnection) {
            p = p.getParent();
        }
        const parent = p; // レポーターの外側
        const prev = p?.getPreviousBlock();
        if (prev) {
            //prev.setStyle("motion");
            addPairBlock(parent, prev);
            hideBlock(prev);
        }
    }

    function patchAllBlocks() {
        const variables = workspace.getVariableMap().getAllVariables();

        for (let v of variables) {
            const uses = getVariableUsesById(v.getId(), workspace);
            
            if (v.getName().substr(0, 1) === "#") { // If it start with "#" / "#"で始まる
                for (let u of uses) {
                    if (u.type === "data_setvariableto") {
                        patchReturnBlock(u);
                    } else if (u.type === "data_variable") {
                        patchCallBlock(u);
                    }
                }
            }
        }
    }

    function makeDebugButton() {
        const btn = document.createElement("button");
        btn.textContent = "DEBUG";
        btn.style.cssText = "position:fixed;top:10px;right:10px;z-index:99999;";
        btn.onclick = patchAllBlocks;
        document.body.appendChild(btn);
    }

    workspace.addChangeListener((e) => {
        if (e.type === ScratchBlocks.Events.BLOCK_CREATE) {
            for (const id of e.ids) {
                const block = workspace.getBlockById(id);
                if (block && block.type === "data_setvariableto") {
                    // ブロックが使っている変数を全部取る
                    const vars = block.getVarModels(); // [VariableModel, ...]
                    const varName = vars[0].getName();
                    if (varName.substr(0, 1) === "#") { // If it starts with #
                        patchReturnBlock(block);
                    }
                }
            }
        }
        if (e.type === ScratchBlocks.Events.BLOCK_CHANGE && e.element === "field") {
            const block = workspace.getBlockById(e.blockId);
            if (!block) return;

            if (block.type === "data_setvariableto" && e.name === "VARIABLE") {
                // The variable selected in the drop-down menu has changed / ドロップダウンで選んでいる変数が変わった
                // e.oldValue / e.newValue are variable IDs.

                const newVar = workspace.getVariableById(e.newValue);
                if (newVar.getName().substr(0, 1) === "#") {
                    patchReturnBlock(block);
                }
            }
        }
        if (e.type === ScratchBlocks.Events.BLOCK_DRAG) {
            if (e.isStart) return;

            for (const block of e.blocks ?? []) {
                const entry = enabledFollowBlocks.get(block.id);
                if (entry) {
                    const target = block; // 移動するブロック
                    const hidden = workspace.getBlockById(entry) ?? error("can't get hidden block!"); // 追従するブロック

                    if (target.previousConnection.isConnected() === false) {
                        // 追従ペアがスクリプトから分離しようとしている

                        // ルートから分離するためhiddenの前接続を切る
                        if (hidden.previousConnection.isConnected()) hidden.previousConnection.disconnect();

                        // 追従側も接続を切る
                        if (hidden.nextConnection.isConnected()) hidden.nextConnection.disconnect();

                        try {
                            const tPosBefore = target.getRelativeToSurfaceXY();
                            const hPosBefore = hidden.getRelativeToSurfaceXY();
                            const hiddenH = hidden.height ?? hidden.getHeightWidth?.().height ?? error("can't get hiddenH");

                            // hidden を (tPosBefore.x, tPosBefore.y - hiddenH) に置けば、
                            // connect 後 target は tPosBefore にスナップする
                            const dx = tPosBefore.x - hPosBefore.x;
                            const dy = (tPosBefore.y - hiddenH) - hPosBefore.y;
                            hidden.getRootBlock().moveBy(dx, dy);

                            let result;
                            internalRun(() => {
                                result = hidden.nextConnection.connect(target.previousConnection); // target.previousConnection.connect(hidden.nextConnection)
                            });

                            if (!result) {
                                console.log("can't connect");
                            }
                        } catch (e) {
                            error("error: " + e.toString());
                        }
                    } else {
                        const hiddenNewParent = target.previousConnection.targetBlock() ?? error("can't get target's connect target");
                        target.previousConnection.disconnect();

                        // 追従側も接続を切る
                        if (hidden.nextConnection.isConnected()) hidden.nextConnection.disconnect();

                        try {
                            let result;
                            let result2;
                            internalRun(() => { // このアドオンの接続チェッカーのパッチを避ける
                                result = hidden.previousConnection.connect(hiddenNewParent.nextConnection);
                                result2 = hidden.nextConnection.connect(target.previousConnection);
                            });

                            if (!result || !result2) {
                                console.log("can't connect");
                            }
                        } catch (e) {
                            error("error: " + e.toString());
                        }
                    }
                }
            }
        }
        if (e.type === ScratchBlocks.Events.BLOCK_DELETE) {
            for (const id of e.ids) enabledFollowBlocks.delete(id);
        }
        if (e.type === ScratchBlocks.Events.FINISHED_LOADING) {
            patchAllBlocks();
        }
    });
    setTimeout(patchAllBlocks, 1000);
}