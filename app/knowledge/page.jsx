import {listKnowledge} from '../../lib/knowledge';
import KnowledgePage from './KnowledgePage';

export default async function Page(){
 return <KnowledgePage initialEntries={await listKnowledge()}/>;
}
