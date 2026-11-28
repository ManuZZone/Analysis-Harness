import {appPath} from '../lib/app-path';
import {redirect} from 'next/navigation';

export default function Page(){
 redirect(appPath('/builder'));
}
