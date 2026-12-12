import { mkCell, mkDoc, normalize, uid, type ID, type TableDoc } from './core/index';

/** Showcase document: stacked headers on all sides, L/G-shaped merge, O-ring around a center cell, rich runs. */
export function buildSeedDoc(): TableDoc {
    const doc = mkDoc(5, 4);
    doc.colWidths = [132, 132, 132, 132];
    doc.rowHeights = [62, 62, 58, 58, 58];
    doc.style.headerBreadth = 36;

    const hcell = (text: string): ID => {
        const id = uid('h');
        doc.cells[id] = mkCell(text ? [{ text }] : []);
        return id;
    };

    // top: 2 tracks (outer title span, inner column names)
    const title = hcell('Taple2 示例表格 · 多边形合并与文本排版');
    const ver = hcell('v2');
    doc.headers.top.enabled = true;
    doc.headers.top.tracks = [
        [title, title, title, ver],
        [hcell('名称'), hcell('说明'), hcell('数值'), hcell('状态')],
    ];

    // bottom: 1 track
    doc.headers.bottom.enabled = true;
    const total = hcell('合计');
    doc.headers.bottom.tracks = [[total, null, hcell('128'), hcell('已汇总')]];

    // left: 1 track with a spanning first cell
    doc.headers.left.enabled = true;
    const span = hcell('概览');
    doc.headers.left.tracks = [[span, span, hcell('环形区'), hcell('中心'), hcell('尾注')]];

    // right: 1 track, one empty slot
    doc.headers.right.enabled = true;
    doc.headers.right.tracks = [[hcell('R·1'), null, hcell('R·3'), hcell('R·4'), hcell('R·5')]];

    // corner extension: the left track cell '概览' itself extends up into the top-left corner (top header enabled)
    normalize(doc);
    doc.headers.left.ext!.top![0]![0] = span;
    doc.headers.left.ext!.top![1]![0] = span;

    // body merges ------------------------------------------------------
    // Γ/L shape: (0,0)(0,1)(0,2)(1,1)(1,2)
    const L = doc.grid[0]![0]!;
    for (const [r, c] of [[0, 1], [0, 2], [1, 1], [1, 2]] as [number, number][]) doc.grid[r]![c] = L;
    doc.cells[L]!.runs = [
        { text: '多边形合并示例：' },
        { text: '这块区域不是矩形', style: { bold: true, color: '#e34234' } },
        { text: '，文本排版会逐行缩进到区域内部，绝不溢出到缺口里。长长的一段文字继续绕着形状走，让你看清每一行的可用宽度都会跟着多边形的轮廓变化，这就是 Pretext 式的排版效果。' },
    ];

    // O-ring rows2-4 cols0-2 around center (3,1)
    const O = doc.grid[2]![0]!;
    for (let r = 2; r <= 4; r++) for (let c = 0; c <= 2; c++) {
        if (r === 3 && c === 1) continue;
        doc.grid[r]![c] = O;
    }
    doc.cells[O]!.runs = [
        { text: '环形合并区。' },
        { text: '文字排到中间一行时，', style: { italic: true } },
        { text: '会自动绕开中心格，从两侧继续。' },
    ];
    const center = doc.grid[3]![1]!;
    doc.cells[center]!.runs = [{ text: '中心', style: { bold: true, size: 18, color: '#2456c8' } }];
    doc.cells[center]!.style = { align: 'center' };

    // single cells with varied runs
    const setRuns = (r: number, c: number, runs: Parameters<typeof mkCell>[0]) => {
        doc.cells[doc.grid[r]![c]!]!.runs = runs ?? [];
    };
    setRuns(0, 3, [{ text: '加粗', style: { bold: true } }, { text: '与', style: {} }, { text: '下划线', style: { underline: true } }]);
    setRuns(1, 0, [{ text: '左中格' }]);
    setRuns(1, 3, [{ text: '大字', style: { size: 20, color: '#1c1e22' } }, { text: '小字', style: { size: 10, color: '#6b675c' } }]);
    setRuns(2, 3, [{ text: '删除线', style: { strike: true } }]);
    setRuns(3, 3, [{ text: '带底色', style: { bg: 'rgba(228,87,46,0.18)' } }]);
    setRuns(4, 3, [{ text: '尾格\n第二行' }]);

    normalize(doc);
    return doc;
}
