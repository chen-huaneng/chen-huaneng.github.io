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

    // 逐张渲染，成功后才替换源码，避免一处语法错误影响整篇文章。
    document.querySelectorAll('.mermaid-diagram').forEach(async (diagram, index) => {
        try {
            const { svg, width, bindFunctions } = await mermaid.render(`mermaid-${index}`, diagram.textContent);
            diagram.innerHTML = svg;
            // 最多缩小 20%，更宽的图可在正文内横向滚动。
            diagram.style.setProperty('--diagram-min-width', `${width * 0.8}px`);
            bindFunctions?.(diagram);
        } catch (error) {
            console.error('Mermaid 图表渲染失败', diagram, error);
        }
    });
})();
