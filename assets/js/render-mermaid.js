(() => {
    const dark = document.documentElement.dataset.theme === 'dark' || document.body.classList.contains('dark');
    mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: dark ? 'dark' : 'default',
        fontFamily: getComputedStyle(document.body).fontFamily,
        themeVariables: { fontSize: '16px' },
        flowchart: { minNodeWidth: 80, nodeSpacing: 36, rankSpacing: 40 },
    });

    // Mermaid 13 的连线记录起止节点，分支文字与连线共用 data-id。
    function connectFlowchart(diagram) {
        const edges = [...diagram.querySelectorAll('.mermaid-flowchart .edge[data-ast]')]
        const labels = new Map([...diagram.querySelectorAll('.edgeLabel[data-id]')]
            .map(label => [label.dataset.id, label]))
        for (const node of diagram.querySelectorAll('.mermaid-flowchart .node[data-id]')) {
            const related = edges.filter(edge =>
                edge.dataset.ast.replace(/^e:/, '').split('>').includes(node.dataset.id))
            function highlight(active) {
                for (const edge of related) {
                    edge.classList.toggle('is-connected', active)
                    labels.get(edge.dataset.id)?.classList.toggle('is-connected', active)
                }
            }
            node.addEventListener('pointerenter', () => highlight(true))
            node.addEventListener('pointerleave', () => highlight(false))
        }
    }

    // 逐张渲染，成功后才替换源码，避免一处语法错误影响整篇文章。
    document.querySelectorAll('.mermaid-diagram').forEach(async (diagram, index) => {
        try {
            const { svg, width, bindFunctions } = await mermaid.render(`mermaid-${index}`, diagram.textContent);
            diagram.innerHTML = svg;
            // 最多缩小 20%，更宽的图可在正文内横向滚动。
            diagram.style.setProperty('--diagram-min-width', `${width * 0.8}px`);
            bindFunctions?.(diagram);
            connectFlowchart(diagram);
        } catch (error) {
            console.error('Mermaid 图表渲染失败', diagram, error);
        }
    });
})();
