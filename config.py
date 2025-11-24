"""
Configuration loader for BookMyShow Monitor
"""
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

class Config:
    """Configuration class for the BookMyShow monitor"""
    
    # Notification settings
    NOTIFICATION_METHOD = os.getenv('NOTIFICATION_METHOD', 'desktop')
    
    # Telegram settings
    TELEGRAM_BOT_TOKEN = os.getenv('TELEGRAM_BOT_TOKEN', '')
    TELEGRAM_CHAT_ID = os.getenv('TELEGRAM_CHAT_ID', '')
    
    # Pushbullet settings
    PUSHBULLET_API_KEY = os.getenv('PUSHBULLET_API_KEY', '')
    
    # Email settings
    EMAIL_FROM = os.getenv('EMAIL_FROM', '')
    EMAIL_PASSWORD = os.getenv('EMAIL_PASSWORD', '')
    EMAIL_TO = os.getenv('EMAIL_TO', '')
    SMTP_SERVER = os.getenv('SMTP_SERVER', 'smtp.gmail.com')
    SMTP_PORT = int(os.getenv('SMTP_PORT', 587))
    
    # Monitoring settings
    CHECK_INTERVAL_MINUTES = int(os.getenv('CHECK_INTERVAL_MINUTES', 15))
    MIN_PRICE = float(os.getenv('MIN_PRICE', 54.34))
    MAX_PRICE = float(os.getenv('MAX_PRICE', 70.00))
    THEATRE_NAME = os.getenv('THEATRE_NAME', 'Cinepolis: BSR Mall, OMR, Thoraipakkam')
    
    # City
    CITY = os.getenv('CITY', 'chennai')
    
    @staticmethod
    def validate():
        """Validate required configuration"""
        errors = []
        
        if Config.NOTIFICATION_METHOD in ['telegram', 'all']:
            if not Config.TELEGRAM_BOT_TOKEN or not Config.TELEGRAM_CHAT_ID:
                errors.append("Telegram bot token and chat ID are required for Telegram notifications")
        
        if Config.NOTIFICATION_METHOD in ['pushbullet', 'all']:
            if not Config.PUSHBULLET_API_KEY:
                errors.append("Pushbullet API key is required for Pushbullet notifications")
        
        if Config.NOTIFICATION_METHOD in ['email', 'all']:
            if not Config.EMAIL_FROM or not Config.EMAIL_PASSWORD:
                errors.append("Email credentials are required for email notifications")
        
        if errors:
            raise ValueError("Configuration errors:\n" + "\n".join(errors))
        
        return True
