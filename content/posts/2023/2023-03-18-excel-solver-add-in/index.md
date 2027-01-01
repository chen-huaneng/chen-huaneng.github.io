---
title: "Excel规划求解无法使用"
date: '2023-03-18T15:39:02+08:00'
draft: false
tags: [ "Excel", "Office", "Windows" ]
---

事情的起因是，昨天在管理信息系统的课上，老师让我们用 Excel 的规划求解加载项来求解类似数学中线性规划问题的时候，我用我的 Excel 来加载线性规划求解加载项失败了，遇到一些未知的原因而导致失败。一开始我以为造成这个结果的原因是我曾经下载并且卸载的 WPS 文件在系统文件中残留，或者是我的 Office 套件出现了文件缺失的问题，或者是我在无意中修改了注册表目录中的一些设置，但是随着我慢慢深入探索这个问题，我发现问题远比我想象中的要复杂。

![Excel 规划求解排查截图](images/image-01.png)

![Excel 规划求解排查截图](images/image-02.png)

![Excel 规划求解排查截图](images/image-03.png)

在近八个小时的摸索过程中，我尝试了很多方法，包括但不限于：

1.  重启 Office 套件，通过 Microsoft 支持和恢复助手彻底卸载 Office 文件残留，修复、重装 Office 套件

2.  重启系统，查看其他 Excel 插件可能产生的冲突

3.  在 Excel 的选项中的信任中心中启用宏选项

4.  切换其他的 Excel 文件打开规划求解加载项

5.  更换 VBA 7.1 和 VBA6 文件中的 VBE6EXT. OLB 文件，重新下载 VBA 相关文件（如：VbaWin 10_V 7.1）并重新启动Excel

6.  在必应、知乎、CSDN、Office 论坛、Microsoft 365 支持、各类博客文章中查询相关问题

7.  修改注册表相关目录，用 Window PowerShell 修改系统管理员权限

8.  切换 Administrator 用户操作 Excel 加载规划求解加载项

9.  ……

![](images/image-04.png)

![](images/image-07.png)

![](images/image-08.png)

![](images/image-09.png)

最后参考了这篇博客文章（[Excel规划求解无法使用 - 不想长大a - 博客园 (cnblogs.com)](https://www.cnblogs.com/jdr-gbl/p/13070108.html)）解决了我的问题，但是如果要使用 Excel 的规划求解加载项还要切换到 Administrator 账户使用 Excel，不能够算是完美且优雅的解决方案，但总算是能够解决燃眉之急。

在桌面下按下组合键 Alt+F4 就可以切换账户登录。

![Windows 账户切换截图](images/image-10.png)

暂时解决了这个问题之后，我自己推断 Excel 不能加载规划求解加载项的问题存在的可能性：

1.  用户是管理员账户，但不是管理员用户 Administrator，因此新添加的管理员用户在执行 Excel 的时候，可能会出现路径读不到的情况，毕竟即使都是管理员用户，也会有权限不一样的时候。因此我切换到原来的 Administrator 账户后，使用该账户打开规划求解的功能，发现能够正常打开。

2.  Win 10 系统更新补丁中的一些文件或者是我下载的一些软件中的路径修改造成了 Excel 读取规划求解加载项失败。

3.  我使用的 Office365 和 Office 套件的其他版本存在一些细微的差别导致了冲突。