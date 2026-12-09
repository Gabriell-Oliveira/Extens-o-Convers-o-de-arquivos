@echo off
rem Iniciado pelo Chrome/Edge. Nao escreva nada na tela aqui: o stdout e do protocolo.
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0conversor_host.ps1" %*
