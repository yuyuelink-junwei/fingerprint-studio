import { createRoot } from 'react-dom/client';
import { App } from './App';
// 内置开源中文字体（Noto Sans SC，SIL OFL 1.1）：即使目标机器没有安装中文字体，
// 启动器界面也不会出现方块或乱码。可变字重 100–900，按 unicode-range 分片按需加载。
import '@fontsource-variable/noto-sans-sc';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root 容器');
createRoot(root).render(<App />);
