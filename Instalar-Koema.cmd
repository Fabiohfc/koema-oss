@echo off
rem Koema - instalador de dois cliques para Windows. Sem administrador; roda o install.ps1 publicado.
title Instalando a Koema
echo Instalando a Koema. Leva alguns minutos; pode deixar esta janela aberta.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u='https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.ps1'; $b=(Invoke-WebRequest $u -UseBasicParsing).RawContentStream.ToArray(); Invoke-Expression ([Text.Encoding]::UTF8.GetString($b))"
if errorlevel 1 (echo. & echo Algo deu errado. Tire um print desta janela e mande para quem te indicou a Koema.)
echo.
pause
