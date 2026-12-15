在右侧栏「决策台」一次提交多个问题，查看模型给出的选项概率和评分分布。要让 Agent 发起决策，先在设置页最下方独立的「允许 Agent 调用」区打开总开关、勾选模型并保存；只开总开关不会授权未勾选的模型。Agent 用 `decision_list_models` 查找已授权且就绪的模型，再用 `decision_run` 执行。

[GitHub 仓库](https://github.com/zswx-1/decision-playground)
