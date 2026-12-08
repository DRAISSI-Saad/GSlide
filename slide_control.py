import os
import win32com.client

class PowerPointController:
    def __init__(self, ppt_path):
        if not os.path.exists(ppt_path):
            raise FileNotFoundError(f"Le fichier {ppt_path} est introuvable.")
        
        self.PowerPoint = win32com.client.Dispatch("PowerPoint.Application")
        self.presentation = self.PowerPoint.Presentations.Open(ppt_path, False, False, False)
        self.presentation.SlideShowSettings.Run()
        self.view = self.presentation.SlideShowWindow.View  

    def next_slide(self):
        try:
            self.view.Next()
        except Exception as e:
            print("Erreur next_slide:", e)

    def previous_slide(self):
        try:
            self.view.Previous()
        except Exception as e:
            print("Erreur previous_slide:", e)

    def toggle_black_screen(self):
        try:
            if self.view.State == 3: # 3 = Black Screen
                self.view.State = 1  # 1 = Running
            else:
                self.view.State = 3
        except Exception as e:
            print("Erreur écran noir:", e)

    def close(self):
        try:
            self.presentation.Close()
            self.PowerPoint.Quit()
        except Exception as e:
            print("Erreur close:", e)