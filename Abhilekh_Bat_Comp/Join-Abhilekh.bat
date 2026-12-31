@echo off
cd /d "%~dp0"
for %%F in (Abhilekh.part0 Abhilekh.part1 Abhilekh.part2 Abhilekh.part3) do if not exist "%%F" (echo Missing %%F - download all parts into this folder. & pause & exit /b 1)
copy /b Abhilekh.part0+Abhilekh.part1+Abhilekh.part2+Abhilekh.part3 Abhilekh-1.1.0-portable.exe >nul
certutil -hashfile Abhilekh-1.1.0-portable.exe SHA256 | find /i "46bdfecd4eb8cbb57162f10f1b98535464df5765605fa43728a70d1a49764ec8" >nul && (echo Abhilekh-1.1.0-portable.exe is ready.) || (echo The joined file is damaged - download the parts again.)
pause
